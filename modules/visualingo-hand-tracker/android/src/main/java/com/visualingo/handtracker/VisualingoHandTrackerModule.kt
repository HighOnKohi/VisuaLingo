package com.visualingo.handtracker

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

@Suppress("unused")
class VisualingoHandTrackerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VisualingoHandTracker")

    View(HandTrackerView::class) {
      Events("onLandmarks", "onTrackerReady", "onTrackerError")

      Prop("facing") { view: HandTrackerView, facing: String ->
        view.setFacing(facing)
      }

      Prop("paused") { view: HandTrackerView, paused: Boolean ->
        view.setPaused(paused)
      }

      Prop("suspended") { view: HandTrackerView, suspended: Boolean ->
        view.setSuspended(suspended)
      }

      Prop("maxHands") { view: HandTrackerView, maxHands: Int ->
        view.setMaxHands(maxHands)
      }

      Prop("accentColor") { view: HandTrackerView, tone: String ->
        view.setAccentTone(tone)
      }

      OnViewDidUpdateProps { view: HandTrackerView ->
        view.applyPendingConfig()
      }

      OnViewDestroys { view: HandTrackerView ->
        view.destroyTracker()
      }
    }
  }
}
