package com.visualingo.handtracker

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View

/**
 * Lightweight GPU-accelerated Android Canvas view that draws MediaPipe 21-point hand
 * skeletons directly over CameraX PreviewView with zero React Native re-renders.
 *
 * Maps unmirrored upright normalized [0..1] landmarks using PreviewView.ScaleType.FILL_CENTER
 * aspect-crop math, and horizontally mirrors ONLY when rendering the front selfie camera.
 */
internal class HandOverlayView(context: Context) : View(context) {
  companion object {
    private val CONNECTIONS = intArrayOf(
      0, 1, 1, 2, 2, 3, 3, 4,
      0, 5, 5, 6, 6, 7, 7, 8,
      0, 9, 9, 10, 10, 11, 11, 12,
      0, 13, 13, 14, 14, 15, 15, 16,
      0, 17, 17, 18, 18, 19, 19, 20,
      5, 9, 9, 13, 13, 17
    )

    private val COLOR_IDLE = Color.parseColor("#1CB0F6")
    private val COLOR_MOTION = Color.parseColor("#FF9600")
    private val COLOR_RECORDING = Color.parseColor("#FF4B4B")
    private val COLOR_MATCH = Color.parseColor("#58CC02")
    private val COLOR_MATCH_DOT = Color.parseColor("#A5ED6E")
    private val COLOR_COOLDOWN = Color.parseColor("#8A9BA8")
    private val COLOR_SECOND = Color.parseColor("#CE82FF")
    private val COLOR_SECOND_DOT = Color.parseColor("#F1E2FF")
  }

  private val lock = Any()
  private var handCount = 0
  private val hand0 = FloatArray(42)
  private val hand1 = FloatArray(42)
  private var frameW = 240
  private var frameH = 320
  private var isFrontCamera = true
  private var accentTone = "idle"

  // Pre-allocated scratch buffer for Canvas.drawLines (23 connections * 4 coords = 92 floats)
  private val lineScratch = FloatArray(CONNECTIONS.size * 2)

  private val density = resources.displayMetrics.density
  private val dotRadius = 3.6f * density

  private val bonePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = 2.8f * density
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
    color = COLOR_IDLE
  }

  private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.FILL
    color = Color.WHITE
  }

  init {
    isClickable = false
    isFocusable = false
    setWillNotDraw(false)
  }

  fun setAccentTone(tone: String) {
    synchronized(lock) {
      if (accentTone == tone) return
      accentTone = tone
    }
    postInvalidate()
  }

  fun updateHands(
    count: Int,
    pts0: FloatArray?,
    pts1: FloatArray?,
    imageW: Int,
    imageH: Int,
    frontCamera: Boolean
  ) {
    synchronized(lock) {
      handCount = count.coerceIn(0, 2)
      if (handCount >= 1 && pts0 != null && pts0.size >= 42) {
        System.arraycopy(pts0, 0, hand0, 0, 42)
      }
      if (handCount >= 2 && pts1 != null && pts1.size >= 42) {
        System.arraycopy(pts1, 0, hand1, 0, 42)
      }
      if (imageW > 0 && imageH > 0) {
        frameW = imageW
        frameH = imageH
      }
      isFrontCamera = frontCamera
    }
    postInvalidate()
  }

  fun clearHands() {
    synchronized(lock) {
      if (handCount == 0) return
      handCount = 0
    }
    postInvalidate()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val vw = width.toFloat()
    val vh = height.toFloat()
    if (vw <= 0f || vh <= 0f) return

    val count: Int
    val fw: Float
    val fh: Float
    val front: Boolean
    val tone: String
    synchronized(lock) {
      count = handCount
      if (count == 0) return
      fw = frameW.toFloat()
      fh = frameH.toFloat()
      front = isFrontCamera
      tone = accentTone
    }

    val scale = maxOf(vw / fw, vh / fh)
    val drawnW = fw * scale
    val drawnH = fh * scale
    val offsetX = (vw - drawnW) * 0.5f
    val offsetY = (vh - drawnH) * 0.5f

    val isMatch = tone == "match"
    val primaryStroke = when (tone) {
      "match" -> COLOR_MATCH
      "recording" -> COLOR_RECORDING
      "motion" -> COLOR_MOTION
      "cooldown" -> COLOR_COOLDOWN
      else -> COLOR_IDLE
    }
    val primaryDot = if (isMatch) COLOR_MATCH_DOT else Color.WHITE

    synchronized(lock) {
      if (count >= 1) {
        drawHand(canvas, hand0, primaryStroke, primaryDot, front, offsetX, offsetY, drawnW, drawnH)
      }
      if (count >= 2) {
        drawHand(
          canvas,
          hand1,
          if (isMatch) COLOR_MATCH else COLOR_SECOND,
          if (isMatch) COLOR_MATCH_DOT else COLOR_SECOND_DOT,
          front,
          offsetX,
          offsetY,
          drawnW,
          drawnH
        )
      }
    }
  }

  private fun drawHand(
    canvas: Canvas,
    pts: FloatArray,
    strokeColor: Int,
    dotColor: Int,
    mirrorX: Boolean,
    offsetX: Float,
    offsetY: Float,
    drawnW: Float,
    drawnH: Float
  ) {
    var li = 0
    var ci = 0
    while (ci < CONNECTIONS.size) {
      val aIdx = CONNECTIONS[ci] * 2
      val bIdx = CONNECTIONS[ci + 1] * 2
      val ax = if (mirrorX) 1f - pts[aIdx] else pts[aIdx]
      val ay = pts[aIdx + 1]
      val bx = if (mirrorX) 1f - pts[bIdx] else pts[bIdx]
      val by = pts[bIdx + 1]
      lineScratch[li++] = offsetX + ax * drawnW
      lineScratch[li++] = offsetY + ay * drawnH
      lineScratch[li++] = offsetX + bx * drawnW
      lineScratch[li++] = offsetY + by * drawnH
      ci += 2
    }

    bonePaint.color = strokeColor
    canvas.drawLines(lineScratch, 0, li, bonePaint)

    dotPaint.color = dotColor
    var i = 0
    while (i < 42) {
      val nx = if (mirrorX) 1f - pts[i] else pts[i]
      val ny = pts[i + 1]
      canvas.drawCircle(offsetX + nx * drawnW, offsetY + ny * drawnH, dotRadius, dotPaint)
      i += 2
    }
  }
}
