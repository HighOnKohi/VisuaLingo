package com.visualingo.handtracker

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.hardware.camera2.CaptureRequest
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Surface
import android.view.ViewGroup
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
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
 *  1. Preview capped at <= 720p (4:3) and <= 30 fps via Camera2Interop.
 *  2. ImageAnalysis runs at 320x240 RGBA_8888 (12x fewer pixels than 720p) with
 *     STRATEGY_KEEP_ONLY_LATEST so frames never queue up.
 *  3. Reusable Bitmap + Matrix rotation buffer eliminates per-frame GC allocations.
 *  4. Frames remain UNMIRRORED upright before MediaPipe so landmarks + handedness match
 *     Python (`ml/collect.py`) and browser (`HandScannerDom.tsx`) bit-for-bit.
 *  5. Native GPU Canvas overlay (`HandOverlayView`) draws skeletons at 30 fps with zero JS lag.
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
  }

  private val onLandmarks by EventDispatcher<Map<String, Any>>()
  private val onTrackerReady by EventDispatcher<Map<String, Any>>()
  private val onTrackerError by EventDispatcher<Map<String, Any>>()

  private val previewView = PreviewView(context).apply {
    // COMPATIBLE (TextureView) clips cleanly inside rounded React Native ScrollViews.
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    scaleType = PreviewView.ScaleType.FILL_CENTER
    setBackgroundColor(Color.parseColor("#131F24"))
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
  private var cameraProvider: ProcessCameraProvider? = null
  private var imageAnalysis: ImageAnalysis? = null

  private val landmarkerLock = Any()
  private var handLandmarker: HandLandmarker? = null

  // Single-flight gate prevents queue buildup or reusing bitmaps while MediaPipe reads them.
  private val isInferring = AtomicBoolean(false)
  private val lastInferStartMs = AtomicLong(0L)
  private val lastInferStartNs = AtomicLong(0L)
  private val lastTimestampMs = AtomicLong(0L)
  private val consecutiveEmptyCount = AtomicInteger(0)
  private val lastEmptyEmitMs = AtomicLong(0L)

  // FPS & latency tracking (updated on MediaPipe callback thread)
  private var perfWindowStartMs = SystemClock.uptimeMillis()
  private var perfFrames = 0
  private var lastMeasuredFps = 0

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

  private var lastWidth = 0
  private var lastHeight = 0

  init {
    setBackgroundColor(Color.parseColor("#131F24"))
    addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    addView(overlayView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  // region Layout (required for CameraX PreviewView inside React Native Fabric)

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
    if (w != lastWidth || h != lastHeight || changed) {
      previewView.layout(0, 0, w, h)
      overlayView.layout(0, 0, w, h)
      lastWidth = w
      lastHeight = h
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (!destroyed && !isSuspended) {
      applyPendingConfig()
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    unbindCamera()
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
        unbindCamera()
      }
      cameraDirty = false
      return
    }

    if (landmarkerDirty || handLandmarker == null) {
      landmarkerDirty = false
      initLandmarkerAsync()
    }

    if (cameraDirty || !cameraBound) {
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
        val baseOptions = BaseOptions.builder()
          .setModelAssetPath(MODEL_ASSET_PATH)
          .setDelegate(delegate)
          .build()

        val options = HandLandmarker.HandLandmarkerOptions.builder()
          .setBaseOptions(baseOptions)
          .setRunningMode(RunningMode.LIVE_STREAM)
          .setNumHands(numHands)
          .setMinHandDetectionConfidence(0.55f)
          .setMinHandPresenceConfidence(0.55f)
          .setMinTrackingConfidence(0.55f)
          .setResultListener { result, inputImage ->
            onLandmarkerResult(result, inputImage)
          }
          .setErrorListener { err ->
            onLandmarkerError(err)
          }
          .build()

        val instance = HandLandmarker.createFromOptions(context.applicationContext, options)
        Log.i(TAG, "Initialized native HandLandmarker (delegate=$label, numHands=$numHands)")
        return instance to label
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
      // Automatically heal devices with broken OpenGL ES TFLite shaders by falling back to CPU NEON.
      preferGpu = false
      initLandmarkerAsync()
      return
    }
    post {
      if (!destroyed) {
        onTrackerError(mapOf("message" to (error.message ?: "Hand tracking error.")))
      }
    }
  }

  private fun onLandmarkerResult(result: HandLandmarkerResult, inputImage: MPImage) {
    val nowNs = SystemClock.elapsedRealtimeNanos()
    val inferMs = ((nowNs - lastInferStartNs.get()).coerceAtLeast(0L)) / 1_000_000.0
    isInferring.set(false)

    if (destroyed || isPaused || isSuspended) {
      overlayView.clearHands()
      return
    }

    val nowMs = SystemClock.uptimeMillis()
    perfFrames += 1
    val elapsedPerf = nowMs - perfWindowStartMs
    if (elapsedPerf >= 1000L) {
      lastMeasuredFps = ((perfFrames * 1000L) / elapsedPerf.coerceAtLeast(1L)).toInt()
      perfFrames = 0
      perfWindowStartMs = nowMs
    }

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
        "fps" to lastMeasuredFps,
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

      val flat = ArrayList<Double>(63)
      val dstOverlay = if (renderedCount == 0) overlayPts0 else overlayPts1
      var oi = 0
      for (j in 0 until 21) {
        val lm = pts[j]
        val x = lm.x()
        val y = lm.y()
        val z = lm.z()
        flat.add(x.toDouble())
        flat.add(y.toDouble())
        flat.add(z.toDouble())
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
      "fps" to lastMeasuredFps,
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

  @OptIn(ExperimentalCamera2Interop::class)
  private fun startCamera() {
    if (destroyed || isSuspended) return

    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      onTrackerError(mapOf("message" to "Camera permission not granted."))
      return
    }

    val lifecycleOwner = appContext.currentActivity as? LifecycleOwner
    if (lifecycleOwner == null) {
      postDelayed({ if (!destroyed && !isSuspended) startCamera() }, 150L)
      return
    }

    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      if (destroyed || isSuspended) return@addListener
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

  @OptIn(ExperimentalCamera2Interop::class)
  private fun bindUseCases(provider: ProcessCameraProvider, lifecycleOwner: LifecycleOwner) {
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

    val previewBuilder = Preview.Builder()
      .setResolutionSelector(previewResSelector)
      .setTargetRotation(Surface.ROTATION_0)

    try {
      // Cap camera ISP sensor frame rate to <= 30 fps (prevents 60 fps power/bandwidth waste)
      Camera2Interop.Extender(previewBuilder)
        .setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(15, 30))
    } catch (_: Throwable) {
    }

    val preview = previewBuilder.build().also {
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

    val analysisBuilder = ImageAnalysis.Builder()
      .setResolutionSelector(analysisResSelector)
      .setTargetRotation(Surface.ROTATION_0)
      .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)

    try {
      Camera2Interop.Extender(analysisBuilder)
        .setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(15, 30))
    } catch (_: Throwable) {
    }

    val analysis = analysisBuilder.build().also {
      it.setAnalyzer(inferenceExecutor) { imageProxy ->
        analyzeFrame(imageProxy)
      }
    }
    imageAnalysis = analysis

    val selector = CameraSelector.Builder()
      .requireLensFacing(lensFacing)
      .build()

    try {
      provider.unbindAll()
      provider.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
      cameraBound = true
    } catch (t: Throwable) {
      // Fallback to default camera if requested lens is missing
      try {
        provider.unbindAll()
        provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
        lensFacing = CameraSelector.LENS_FACING_BACK
        cameraBound = true
      } catch (fallbackErr: Throwable) {
        cameraBound = false
        Log.e(TAG, "CameraX bindToLifecycle failed: ${fallbackErr.message}", fallbackErr)
        onTrackerError(mapOf("message" to (fallbackErr.message ?: "Unable to bind camera.")))
      }
    }
  }

  private fun analyzeFrame(imageProxy: ImageProxy) {
    try {
      if (destroyed || isPaused || isSuspended) return

      val landmarker = synchronized(landmarkerLock) { handLandmarker } ?: return

      val nowMs = SystemClock.uptimeMillis()
      if (!isInferring.compareAndSet(false, true)) {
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

  private fun unbindCamera() {
    cameraBound = false
    imageAnalysis?.clearAnalyzer()
    imageAnalysis = null
    try {
      cameraProvider?.unbindAll()
    } catch (_: Throwable) {
    }
    overlayView.clearHands()
    isInferring.set(false)
  }

  fun destroyTracker() {
    if (destroyed) return
    destroyed = true
    unbindCamera()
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
