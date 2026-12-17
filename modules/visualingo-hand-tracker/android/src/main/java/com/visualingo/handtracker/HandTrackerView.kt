package com.visualingo.handtracker

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Surface
import android.view.View
import android.view.ViewGroup
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * Native Android high-FPS hand tracker powered by CameraX + MediaPipe Tasks Vision C++ (`LIVE_STREAM`).
 *
 * Key optimizations over WebView MediaPipe:
 *  1. Preview capped at <= 720p (4:3) and negotiated <= 30 fps target range.
 *  2. ImageAnalysis runs at 320x240 RGBA_8888 (12x fewer pixels than 720p) with
 *     STRATEGY_KEEP_ONLY_LATEST so frames never queue up.
 *  3. Reusable Bitmap + Matrix rotation buffer eliminates per-frame GC allocations.
 *  4. Frames remain UNMIRRORED upright before MediaPipe so landmarks + handedness match
 *     Python (`ml/collect.py`) and browser (`HandScannerDom.tsx`) bit-for-bit.
 *  5. Native GPU Canvas overlay (`HandOverlayView`) draws skeletons at 30 fps with zero JS lag.
 *  6. Explicit child re-measure on PreviewView hierarchy changes prevents React Native Fabric
 *     from leaving PreviewView's internal TextureView stuck at 0x0.
 */
@SuppressLint("ViewConstructor")
internal class HandTrackerView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  companion object {
    private const val TAG = "VisuaLingoHandTracker"
    private const val MODEL_ASSET_PATH = "hand_landmarker.task"
    private const val EMPTY_HEARTBEAT_MS = 250L
    private const val INFER_STUCK_TIMEOUT_MS = 1500L
    private const val MAX_GPU_ERRORS_BEFORE_FALLBACK = 3
  }

  private val onLandmarks by EventDispatcher<Map<String, Any>>()
  private val onTrackerReady by EventDispatcher<Map<String, Any>>()
  private val onTrackerError by EventDispatcher<Map<String, Any>>()

  private val previewView = PreviewView(context).apply {
    // COMPATIBLE (TextureView) clips cleanly inside rounded React Native ScrollViews.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
    elevation = 0f
  }

  private val overlayView = HandOverlayView(context)

  private val inferenceExecutor: ExecutorService = Executors.newSingleThreadExecutor()
  private val mainExecutor = ContextCompat.getMainExecutor(context)

  @Volatile private var destroyed = false
  @Volatile private var isPaused = false
  @Volatile private var isSuspended = false
  @Volatile private var lensFacing = CameraSelector.LENS_FACING_FRONT
  @Volatile private var maxHands = 2
  @Volatile private var preferGpu = true
  @Volatile private var activeDelegate = "GPU"

  private var cameraDirty = true
  private var landmarkerDirty = true
  private var cameraBound = false
  private var cameraStarting = false
  private var cameraProvider: ProcessCameraProvider? = null
  private var boundCamera: Camera? = null
  private var boundPreview: Preview? = null
  private var boundAnalysis: ImageAnalysis? = null

  private val landmarkerLock = Any()
  private var handLandmarker: HandLandmarker? = null

  // Single-flight gate prevents queue buildup or reusing bitmaps while MediaPipe reads them.
  private val isInferring = AtomicBoolean(false)
  private val lastInferStartMs = AtomicLong(0L)
  private val lastInferStartNs = AtomicLong(0L)
  private val lastTimestampMs = AtomicLong(0L)
  private val consecutiveEmptyCount = AtomicInteger(0)
  private val lastEmptyEmitMs = AtomicLong(0L)
  private val gpuConsecutiveErrors = AtomicInteger(0)

  // FPS & latency tracking (updated on camera/MediaPipe threads)
  private var perfWindowStartMs = SystemClock.uptimeMillis()
  private var perfFrames = 0
  private var lastMeasuredFps = 0
  private var lastCameraFps = 0
  private var lastAvgInferMs = 0
  private var inferMsSum = 0.0
  private val cameraWindowStartMs = AtomicLong(SystemClock.uptimeMillis())
  private val cameraWindowFrames = AtomicInteger(0)
  private val totalDroppedFrames = AtomicInteger(0)

  // Reusable pixel buffers (touched ONLY on inferenceExecutor)
  private var rawBitmap: Bitmap? = null
  private var packedBuffer: ByteBuffer? = null
  private var scratchRow: ByteArray? = null
  private var rotatedBitmap: Bitmap? = null
  private var rotatedCanvas: Canvas? = null
  private val rotationMatrix = Matrix()

  // Reusable overlay coordinate arrays (touched ONLY inside onLandmarkerResult)
  private val overlayPts0 = FloatArray(42)
  private val overlayPts1 = FloatArray(42)

  // React Native Fabric ignores Android's requestLayout() from dynamically added children
  // (like PreviewView's internal TextureView). Re-measuring/laying out our children explicitly
  // guarantees TextureView receives non-zero bounds and creates its SurfaceTexture.
  private val measureAndLayoutRunnable = Runnable {
    if (destroyed) return@Runnable
    val w = width
    val h = height
    if (w > 0 && h > 0) {
      layoutChildrenExact(w, h)
    }
  }

  init {
    setBackgroundColor(Color.parseColor("#0E1318"))

    // Mirror ExpoCameraView's exact Fabric workaround when PreviewView adds its TextureView child.
    previewView.setOnHierarchyChangeListener(object : OnHierarchyChangeListener {
      override fun onChildViewRemoved(parent: View?, child: View?) = Unit
      override fun onChildViewAdded(parent: View?, child: View?) {
        val w = width.takeIf { it > 0 } ?: measuredWidth
        val h = height.takeIf { it > 0 } ?: measuredHeight
        if (w > 0 && h > 0) {
          parent?.measure(
            MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY)
          )
          parent?.layout(0, 0, w, h)
        }
        post(measureAndLayoutRunnable)
      }
    })

    addView(
      previewView,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    )
    addView(
      overlayView,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    )
  }

  // region Layout (required for CameraX PreviewView inside React Native Fabric)

  private fun layoutChildrenExact(w: Int, h: Int) {
    val wSpec = MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY)
    val hSpec = MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY)
    previewView.measure(wSpec, hSpec)
    previewView.layout(0, 0, w, h)
    overlayView.measure(wSpec, hSpec)
    overlayView.layout(0, 0, w, h)
  }

  override fun requestLayout() {
    super.requestLayout()
    removeCallbacks(measureAndLayoutRunnable)
    post(measureAndLayoutRunnable)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    measureChild(previewView, widthMeasureSpec, heightMeasureSpec)
    measureChild(overlayView, widthMeasureSpec, heightMeasureSpec)
    setMeasuredDimension(
      ViewGroup.resolveSize(previewView.measuredWidth, widthMeasureSpec),
      ViewGroup.resolveSize(previewView.measuredHeight, heightMeasureSpec)
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    val w = right - left
    val h = bottom - top
    if (w > 0 && h > 0) {
      layoutChildrenExact(w, h)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!destroyed && !isSuspended) {
      applyPendingConfig()
      post(measureAndLayoutRunnable)
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    removeCallbacks(measureAndLayoutRunnable)
    unbindOwnUseCases()
  }

  // endregion

  // region Props

  fun setFacing(value: String) {
    val next = if (value == "back" || value == "environment") {
      CameraSelector.LENS_FACING_BACK
    } else {
      CameraSelector.LENS_FACING_FRONT
    }
    if (next != lensFacing) {
      lensFacing = next
      cameraDirty = true
    }
  }

  fun setPaused(value: Boolean) {
    if (value != isPaused) {
      isPaused = value
      if (value) {
        overlayView.clearHands()
        isInferring.set(false)
      }
    }
  }

  fun setSuspended(value: Boolean) {
    if (value != isSuspended) {
      isSuspended = value
      cameraDirty = true
      if (value) {
        overlayView.clearHands()
        isInferring.set(false)
      }
    }
  }

  fun setMaxHands(value: Int) {
    val clamped = value.coerceIn(1, 2)
    if (clamped != maxHands) {
      maxHands = clamped
      landmarkerDirty = true
    }
  }

  fun setAccentTone(tone: String) {
    overlayView.setAccentTone(tone)
  }

  fun applyPendingConfig() {
    if (destroyed) return

    if (isSuspended) {
      if (cameraBound) {
        unbindOwnUseCases()
      }
      cameraDirty = false
      return
    }

    if (landmarkerDirty || handLandmarker == null) {
      landmarkerDirty = false
      initLandmarkerAsync()
    }

    if (isAttachedToWindow && (cameraDirty || (!cameraBound && !cameraStarting))) {
      cameraDirty = false
      startCamera()
    }
  }

  // endregion

  // region MediaPipe HandLandmarker lifecycle

  private fun initLandmarkerAsync() {
    val targetHands = maxHands
    val tryGpu = preferGpu
    inferenceExecutor.execute {
      if (destroyed) return@execute
      synchronized(landmarkerLock) {
        try {
          handLandmarker?.close()
        } catch (_: Throwable) {
        }
        handLandmarker = null
        isInferring.set(false)
        gpuConsecutiveErrors.set(0)

        val created = createLandmarker(targetHands, tryGpu)
        if (created != null) {
          handLandmarker = created.first
          activeDelegate = created.second
          val readyDelegate = activeDelegate
          post {
            if (!destroyed) {
              onTrackerReady(
                mapOf(
                  "delegate" to readyDelegate,
                  "maxHands" to targetHands
                )
              )
            }
          }
        }
      }
    }
  }

  private fun createLandmarker(numHands: Int, tryGpu: Boolean): Pair<HandLandmarker, String>? {
    val delegates = if (tryGpu) {
      listOf(Delegate.GPU to "GPU", Delegate.CPU to "CPU")
    } else {
      listOf(Delegate.CPU to "CPU")
    }

    var firstErr: Throwable? = null
    for ((delegate, label) in delegates) {
      try {
        val baseOptionsBuilder = BaseOptions.builder()
          .setModelAssetPath(MODEL_ASSET_PATH)
          .setDelegate(delegate)
        if (delegate == Delegate.GPU) {
          val gpuCacheDir = File(context.applicationContext.codeCacheDir, "mp_gpu_cache").apply {
            mkdirs()
          }
          val gpuOptions = BaseOptions.DelegateOptions.GpuOptions.builder()
            .setCachedKernelPath(gpuCacheDir.absolutePath)
            .setSerializedModelDir(gpuCacheDir.absolutePath)
            .setModelToken("visualingo_hand_landmarker_v1_h$numHands")
            .build()
          baseOptionsBuilder.setDelegateOptions(gpuOptions)
        }
        val baseOptions = baseOptionsBuilder.build()

        val options = HandLandmarker.HandLandmarkerOptions.builder()
          .setBaseOptions(baseOptions)
          .setRunningMode(RunningMode.LIVE_STREAM)
          .setNumHands(numHands)
          .setMinHandDetectionConfidence(0.50f)
          .setMinHandPresenceConfidence(0.40f)
          .setMinTrackingConfidence(0.35f)
          .setResultListener { result, inputImage ->
            onLandmarkerResult(result, inputImage)
          }
          .setErrorListener { err ->
            onLandmarkerError(err)
          }
          .build()

        val instance = HandLandmarker.createFromOptions(context.applicationContext, options)
        val resolvedLabel = if (tryGpu && delegate != Delegate.GPU) "CPU (GPU err)" else label
        Log.i(TAG, "Initialized native HandLandmarker (delegate=$resolvedLabel, numHands=$numHands)")
        return instance to resolvedLabel
      } catch (t: Throwable) {
        if (firstErr == null) firstErr = t
        Log.w(TAG, "Failed to init HandLandmarker with delegate=$label: ${t.javaClass.simpleName}: ${t.message}", t)
      }
    }

    val root = firstErr?.cause ?: firstErr
    val msg = if (root != null) {
      "${root.javaClass.simpleName}: ${root.message ?: "Failed to initialize native MediaPipe HandLandmarker."}"
    } else {
      "Failed to initialize native MediaPipe HandLandmarker."
    }
    post {
      if (!destroyed) {
        onTrackerError(mapOf("message" to msg))
      }
    }
    return null
  }

  private fun onLandmarkerError(error: RuntimeException) {
    isInferring.set(false)
    Log.w(TAG, "HandLandmarker runtime error (delegate=$activeDelegate): ${error.message}")
    if (activeDelegate == "GPU" && preferGpu && !destroyed) {
      if (gpuConsecutiveErrors.incrementAndGet() >= MAX_GPU_ERRORS_BEFORE_FALLBACK) {
        // Fallback to CPU NEON only after repeated GPU errors (avoid disabling on 1 transient frame).
        preferGpu = false
        initLandmarkerAsync()
      }
      return
    }
    post {
      if (!destroyed) {
        onTrackerError(mapOf("message" to (error.message ?: "Hand tracking error.")))
      }
    }
  }

  private fun onLandmarkerResult(result: HandLandmarkerResult, inputImage: MPImage) {
    gpuConsecutiveErrors.set(0)
    val nowNs = SystemClock.elapsedRealtimeNanos()
    val inferMs = ((nowNs - lastInferStartNs.get()).coerceAtLeast(0L)) / 1_000_000.0
    isInferring.set(false)

    if (destroyed || isPaused || isSuspended) {
      overlayView.clearHands()
      return
    }

    val nowMs = SystemClock.uptimeMillis()
    perfFrames += 1
    inferMsSum += inferMs
    val elapsedPerf = nowMs - perfWindowStartMs
    if (elapsedPerf >= 1000L) {
      lastMeasuredFps = ((perfFrames * 1000L) / elapsedPerf.coerceAtLeast(1L)).toInt()
      lastAvgInferMs = (inferMsSum / perfFrames.coerceAtLeast(1)).toInt()
      perfFrames = 0
      inferMsSum = 0.0
      perfWindowStartMs = nowMs
    }
    val droppedNow = totalDroppedFrames.get()

    val landmarkLists = result.landmarks()
    val handednessLists = result.handedness()
    val validCount = landmarkLists.size.coerceAtMost(2)

    if (validCount == 0) {
      overlayView.clearHands()
      val empties = consecutiveEmptyCount.incrementAndGet()
      // Send first 3 empty frames immediately so TemporalRecognitionEngine detects hand exit
      // cleanly, then throttle idle empty updates to 4 Hz to keep Hermes JS idle.
      if (empties > 3 && nowMs - lastEmptyEmitMs.get() < EMPTY_HEARTBEAT_MS) {
        return
      }
      lastEmptyEmitMs.set(nowMs)
      val emptyPayload = mapOf<String, Any>(
        "timestampMs" to result.timestampMs().toDouble(),
        "inferMs" to inferMs,
        "avgInferMs" to lastAvgInferMs,
        "fps" to lastMeasuredFps,
        "cameraFps" to lastCameraFps,
        "droppedFrames" to droppedNow,
        "delegate" to activeDelegate,
        "hands" to emptyList<Map<String, Any>>()
      )
      post {
        if (!destroyed && !isPaused && !isSuspended) {
          onLandmarks(emptyPayload)
        }
      }
      return
    }

    consecutiveEmptyCount.set(0)
    val front = lensFacing == CameraSelector.LENS_FACING_FRONT
    val handsPayload = ArrayList<Map<String, Any>>(validCount)
    var renderedCount = 0

    for (i in 0 until validCount) {
      val pts = landmarkLists[i]
      if (pts.size != 21) continue

      val flat = DoubleArray(63)
      val dstOverlay = if (renderedCount == 0) overlayPts0 else overlayPts1
      var fi = 0
      var oi = 0
      for (j in 0 until 21) {
        val lm = pts[j]
        val x = lm.x()
        val y = lm.y()
        val z = lm.z()
        flat[fi++] = x.toDouble()
        flat[fi++] = y.toDouble()
        flat[fi++] = z.toDouble()
        dstOverlay[oi++] = x
        dstOverlay[oi++] = y
      }

      val handed = handednessLists.getOrNull(i)?.firstOrNull()?.categoryName() ?: "Right"
      handsPayload.add(
        mapOf(
          "handedness" to handed,
          "points" to flat
        )
      )
      renderedCount += 1
    }

    if (renderedCount > 0) {
      overlayView.updateHands(
        count = renderedCount,
        pts0 = overlayPts0,
        pts1 = if (renderedCount >= 2) overlayPts1 else null,
        imageW = inputImage.width,
        imageH = inputImage.height,
        frontCamera = front
      )
    } else {
      overlayView.clearHands()
    }

    val payload = mapOf<String, Any>(
      "timestampMs" to result.timestampMs().toDouble(),
      "inferMs" to inferMs,
      "avgInferMs" to lastAvgInferMs,
      "fps" to lastMeasuredFps,
      "cameraFps" to lastCameraFps,
      "droppedFrames" to droppedNow,
      "delegate" to activeDelegate,
      "hands" to handsPayload
    )
    post {
      if (!destroyed && !isPaused && !isSuspended) {
        onLandmarks(payload)
      }
    }
  }

  // endregion

  // region CameraX pipeline

  private fun startCamera() {
    if (destroyed || isSuspended || !isAttachedToWindow) return

    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      onTrackerError(mapOf("message" to "Camera permission not granted."))
      return
    }

    val lifecycleOwner = appContext.currentActivity as? LifecycleOwner
    if (lifecycleOwner == null) {
      postDelayed({ if (!destroyed && !isSuspended && isAttachedToWindow) startCamera() }, 150L)
      return
    }

    cameraStarting = true
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      cameraStarting = false
      if (destroyed || isSuspended || !isAttachedToWindow) return@addListener
      try {
        val provider = future.get()
        cameraProvider = provider
        bindUseCases(provider, lifecycleOwner)
      } catch (t: Throwable) {
        Log.e(TAG, "CameraX provider failed: ${t.message}", t)
        onTrackerError(mapOf("message" to (t.message ?: "Unable to start Android camera.")))
      }
    }, mainExecutor)
  }

  private fun bindUseCases(provider: ProcessCameraProvider, lifecycleOwner: LifecycleOwner) {
    // Unbind ONLY our own prior use cases so switching tabs/views cannot kill a sibling mount.
    unbindOwnUseCases()

    // 4:3 on BOTH Preview (<= 720p) and ImageAnalysis (320x240) guarantees identical sensor FOV
    // so skeleton coordinates align pixel-accurately over the live video preview.
    val previewResSelector = ResolutionSelector.Builder()
      .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
      .setResolutionStrategy(
        ResolutionStrategy(
          Size(960, 720),
          ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER
        )
      )
      .build()

    val preview = Preview.Builder()
      .setResolutionSelector(previewResSelector)
      .setTargetRotation(Surface.ROTATION_0)
      .setTargetFrameRate(Range(15, 30))
      .build()
      .also {
        it.surfaceProvider = previewView.surfaceProvider
      }

    val analysisResSelector = ResolutionSelector.Builder()
      .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
      .setResolutionStrategy(
        ResolutionStrategy(
          Size(320, 240),
          ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER
        )
      )
      .build()

    val analysis = ImageAnalysis.Builder()
      .setResolutionSelector(analysisResSelector)
      .setTargetRotation(Surface.ROTATION_0)
      .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .build()
      .also {
        it.setAnalyzer(inferenceExecutor) { imageProxy ->
          analyzeFrame(imageProxy)
        }
      }

    val selector = CameraSelector.Builder()
      .requireLensFacing(lensFacing)
      .build()

    try {
      provider.unbindAll()
      val cam = provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
      boundCamera = cam
      boundPreview = preview
      boundAnalysis = analysis
      cameraBound = true
      observeCameraErrors(cam, lifecycleOwner)
      post(measureAndLayoutRunnable)
    } catch (t: Throwable) {
      // Fallback to default camera if requested lens is missing
      try {
        provider.unbindAll()
        val cam = provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
        lensFacing = CameraSelector.LENS_FACING_BACK
        boundCamera = cam
        boundPreview = preview
        boundAnalysis = analysis
        cameraBound = true
        observeCameraErrors(cam, lifecycleOwner)
        post(measureAndLayoutRunnable)
      } catch (fallbackErr: Throwable) {
        cameraBound = false
        Log.e(TAG, "CameraX bindToLifecycle failed: ${fallbackErr.message}", fallbackErr)
        onTrackerError(mapOf("message" to (fallbackErr.message ?: "Unable to bind camera.")))
      }
    }
  }

  private fun observeCameraErrors(cam: Camera, lifecycleOwner: LifecycleOwner) {
    cam.cameraInfo.cameraState.observe(lifecycleOwner) { state ->
      val err = state.error ?: return@observe
      Log.e(TAG, "CameraX state error code=${err.code}", err.cause)
      if (!destroyed && !isSuspended) {
        onTrackerError(mapOf("message" to "Camera error (code ${err.code})"))
      }
    }
  }

  private fun analyzeFrame(imageProxy: ImageProxy) {
    try {
      if (destroyed || isPaused || isSuspended) return

      val landmarker = synchronized(landmarkerLock) { handLandmarker } ?: return

      val nowMs = SystemClock.uptimeMillis()
      val camFrames = cameraWindowFrames.incrementAndGet()
      val camStart = cameraWindowStartMs.get()
      val camElapsed = nowMs - camStart
      if (camElapsed >= 1000L && cameraWindowStartMs.compareAndSet(camStart, nowMs)) {
        lastCameraFps = ((camFrames * 1000L) / camElapsed.coerceAtLeast(1L)).toInt()
        cameraWindowFrames.set(0)
      }

      if (!isInferring.compareAndSet(false, true)) {
        totalDroppedFrames.incrementAndGet()
        // Safety recovery in case a callback was ever dropped
        if (nowMs - lastInferStartMs.get() > INFER_STUCK_TIMEOUT_MS) {
          isInferring.set(false)
        }
        return
      }

      val srcW = imageProxy.width
      val srcH = imageProxy.height
      if (srcW <= 0 || srcH <= 0) {
        isInferring.set(false)
        return
      }

      // Copy CameraX RGBA_8888 plane into reusable rawBitmap (handles padded rowStride safely)
      val plane = imageProxy.planes[0]
      val buffer = plane.buffer
      val rowStride = plane.rowStride
      val pixelStride = plane.pixelStride
      val tightRowBytes = srcW * 4

      val srcBmp = ensureRawBitmap(srcW, srcH)
      buffer.rewind()
      if (pixelStride == 4 && rowStride == tightRowBytes) {
        srcBmp.copyPixelsFromBuffer(buffer)
      } else {
        val packed = ensurePackedBuffer(tightRowBytes * srcH)
        packed.clear()
        val rowTemp = ensureScratchRow(tightRowBytes)
        for (row in 0 until srcH) {
          buffer.position(row * rowStride)
          buffer.get(rowTemp, 0, tightRowBytes)
          packed.put(rowTemp, 0, tightRowBytes)
        }
        packed.rewind()
        srcBmp.copyPixelsFromBuffer(packed)
      }

      // Rotate to upright portrait WITHOUT horizontal mirroring (strict parity with Python & Web!)
      val rotDeg = imageProxy.imageInfo.rotationDegrees
      val inputBitmap: Bitmap = if (rotDeg == 0) {
        srcBmp
      } else {
        val swap = rotDeg == 90 || rotDeg == 270
        val dstW = if (swap) srcH else srcW
        val dstH = if (swap) srcW else srcH
        val dstBmp = ensureRotatedBitmap(dstW, dstH)
        rotationMatrix.reset()
        rotationMatrix.postTranslate(-srcW * 0.5f, -srcH * 0.5f)
        rotationMatrix.postRotate(rotDeg.toFloat())
        rotationMatrix.postTranslate(dstW * 0.5f, dstH * 0.5f)
        rotatedCanvas?.drawBitmap(srcBmp, rotationMatrix, null)
        dstBmp
      }

      val mpImage = BitmapImageBuilder(inputBitmap).build()
      val ts = nextMonotonicTs(nowMs)
      lastInferStartMs.set(nowMs)
      lastInferStartNs.set(SystemClock.elapsedRealtimeNanos())

      try {
        landmarker.detectAsync(mpImage, ts)
      } catch (t: Throwable) {
        isInferring.set(false)
        Log.w(TAG, "detectAsync threw: ${t.message}")
      }
    } finally {
      imageProxy.close()
    }
  }

  private fun nextMonotonicTs(nowMs: Long): Long {
    while (true) {
      val prev = lastTimestampMs.get()
      val next = maxOf(nowMs, prev + 1L)
      if (lastTimestampMs.compareAndSet(prev, next)) return next
    }
  }

  private fun ensureRawBitmap(w: Int, h: Int): Bitmap {
    val cur = rawBitmap
    if (cur != null && !cur.isRecycled && cur.width == w && cur.height == h) return cur
    cur?.recycle()
    return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { rawBitmap = it }
  }

  private fun ensurePackedBuffer(bytes: Int): ByteBuffer {
    val cur = packedBuffer
    if (cur != null && cur.capacity() >= bytes) return cur
    return ByteBuffer.allocateDirect(bytes).also { packedBuffer = it }
  }

  private fun ensureScratchRow(bytes: Int): ByteArray {
    val cur = scratchRow
    if (cur != null && cur.size >= bytes) return cur
    return ByteArray(bytes).also { scratchRow = it }
  }

  private fun ensureRotatedBitmap(w: Int, h: Int): Bitmap {
    val cur = rotatedBitmap
    if (cur != null && !cur.isRecycled && cur.width == w && cur.height == h) return cur
    cur?.recycle()
    val next = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    rotatedBitmap = next
    rotatedCanvas = Canvas(next)
    return next
  }

  private fun unbindOwnUseCases() {
    cameraBound = false
    cameraStarting = false
    val p = boundPreview
    val a = boundAnalysis
    boundPreview = null
    boundAnalysis = null
    boundCamera = null
    a?.clearAnalyzer()
    try {
      val provider = cameraProvider
      if (provider != null) {
        when {
          p != null && a != null -> provider.unbind(p, a)
          p != null -> provider.unbind(p)
          a != null -> provider.unbind(a)
        }
      }
    } catch (_: Throwable) {
    }
    overlayView.clearHands()
    isInferring.set(false)
  }

  fun destroyTracker() {
    if (destroyed) return
    destroyed = true
    removeCallbacks(measureAndLayoutRunnable)
    unbindOwnUseCases()
    inferenceExecutor.execute {
      synchronized(landmarkerLock) {
        try {
          handLandmarker?.close()
        } catch (_: Throwable) {
        }
        handLandmarker = null
      }
      rawBitmap?.recycle()
      rawBitmap = null
      rotatedBitmap?.recycle()
      rotatedBitmap = null
      rotatedCanvas = null
      packedBuffer = null
      scratchRow = null
    }
    inferenceExecutor.shutdown()
  }

  // endregion
}
