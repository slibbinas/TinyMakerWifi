#include <esp_timer.h>

// One-shot timer that cuts the UV LED at the exposure deadline no matter what
// the wait loop below is doing. Everything that loop calls blocks - a button
// press redraws the screen (~100-300 ms, since upstream 1.0.2), HTTP service
// sends a page - and a blocked loop used to stretch that layer's exposure by
// the blocking time. The timer makes the light's OFF edge exact; the loop's
// own digitalWrite(LOW) stays authoritative for cancel (the timer would let a
// canceled exposure burn to full time) and as the fallback.
static esp_timer_handle_t uvOffTimer = nullptr;
static void uvOffTimerCb(void *) { digitalWrite(LED, LOW); }

// The same one-shot hardware-timer backstop for UV uses outside turn_on_LED()
// (LCD test): the LED goes off at ms even if the caller's loop never returns.
void uvLedArmSafetyOff(uint32_t ms) {
  if (!uvOffTimer) {
    esp_timer_create_args_t targs = {};
    targs.callback = uvOffTimerCb;
    targs.name = "uvoff";
    esp_timer_create(&targs, &uvOffTimer);
  }
  if (uvOffTimer) {
    esp_timer_stop(uvOffTimer);
    esp_timer_start_once(uvOffTimer, (uint64_t)ms * 1000ULL);
  }
}

void uvLedDisarmSafetyOff() {
  if (uvOffTimer) esp_timer_stop(uvOffTimer);
}

// Light-zone test: a full-screen plate with 5 x 4 places of 8 small squares, the model the
// dashboard's Even light calibration puts on the card. Each square is lit for its own time
// within the same layer: the shortest go black first, as in runExpTest(). The geometry must
// match the model (scripts/dev/zonu_modelis.py). zoneX/zoneY count from the top left of the
// part in the hand, arrow up; the mask shows it mirrored top to bottom.
static const int ZONE_PLATE_LAYERS = 9, ZONE_LAYERS = 39;
static const int16_t zoneX[5] = {4, 68, 132, 195, 259}, zoneY[4] = {4, 72, 141, 209};
static const int ZONE_SQ = 12, ZONE_PITCH = 15;
static const int EVEN_CELL = 8;   // 8 px = 1 mm: no visible zone borders

static long zoneStepMs(int k) { return (long)evenTopDs * zoneStepPct[k]; }   // ds * % = ms

static bool zoneTestModel() {
  return layer_counter == ZONE_LAYERS && String(foldersel_long).startsWith("Even-light-test");
}

// Percent at a mask pixel: bilinear between the centres of the places, flat outside them.
static int evenPctAt(int mx, int my) {
  const int x = mx, y = gfx1->height() - 1 - my;     // the mask is mirrored top to bottom
  const int hw = (3 * ZONE_PITCH + ZONE_SQ) / 2, hh = (ZONE_PITCH + ZONE_SQ) / 2;
  int c = 0, r = 0;
  while (c < 3 && x >= zoneX[c + 1] + hw) c++;
  while (r < 2 && y >= zoneY[r + 1] + hh) r++;
  const float u = constrain((float)(x - zoneX[c] - hw) / (zoneX[c + 1] - zoneX[c]), 0.0f, 1.0f);
  const float v = constrain((float)(y - zoneY[r] - hh) / (zoneY[r + 1] - zoneY[r]), 0.0f, 1.0f);
  return lroundf((evenPct[r][c] * (1 - u) + evenPct[r][c + 1] * u) * (1 - v) +
                 (evenPct[r + 1][c] * (1 - u) + evenPct[r + 1][c + 1] * u) * v);
}

// Black out the cells whose time ran out between two moments of the exposure.
static void evenBlank(int fromPct, int toPct) {
  for (int y = 0; y < gfx1->height(); y += EVEN_CELL)
    for (int x = 0; x < gfx1->width(); x += EVEN_CELL) {
      const int p = evenPctAt(x + EVEN_CELL / 2, y + EVEN_CELL / 2);
      if (p > fromPct && p <= toPct) gfx1->fillRect(x, y, EVEN_CELL, EVEN_CELL, BLACK);
    }
}

// Even light of the layer being exposed. The exposure loop ticks it, and so does everything
// that sends a long answer to a browser meanwhile (netRoom), so a page on its way does not
// leave the strong places lit too long.
static bool evenOn = false;            // a layer is being evened right now
static unsigned long evenLitAt = 0;    // when its light came on
static unsigned long evenExpMs = 0;    // its full exposure
static unsigned long evenTickMs = 0;   // moment of the exposure at the last tick
static int evenDonePct = 0;            // percent of the exposure already blacked out
unsigned long evenLagMs = 0;           // latest a place went black in the last print (upper bound)

static void evenLightStart(unsigned long litAt, unsigned long expMs) {
  const int first = evenMinPct();      // the strongest place goes black at this percent
  if (current_layer == Base_Layer + Transition_Layer + 1) evenLagMs = 0;
  evenLitAt = litAt;
  evenExpMs = expMs;
  evenDonePct = first - 1;
  evenTickMs = expMs * first / 100;    // nothing can be late before this
  evenOn = expMs > 0;
}

void evenLightTick() {
  if (!evenOn) return;
  const unsigned long now = min(millis() - evenLitAt, evenExpMs);
  if (now > evenTickMs) {
    evenLagMs = max(evenLagMs, now - evenTickMs);
    evenTickMs = now;
  }
  const int pct = min(99UL, now * 100UL / evenExpMs);
  if (pct > evenDonePct) { evenBlank(evenDonePct, pct); evenDonePct = pct; }
}

// Zone test: black out the squares whose time ran out between two moments of the exposure.
// The check print (even light on, not measuring) shortens all 8 times of a place by its percent,
// so it shows whether the map works: every place should keep about the same number of squares.
static void zoneBlank(long fromMs, long toMs) {
  for (int r = 0; r < 4; r++)
    for (int c = 0; c < 5; c++)
      for (int k = 0; k < ZONE_STEPS; k++) {
        const int x = zoneX[c] + (k % 4) * ZONE_PITCH;
        const int y = gfx1->height() - ZONE_SQ - zoneY[r] - (k / 4) * ZONE_PITCH;
        const int pct = evenLightEnabled && !evenMeasure ? evenPct[r][c] : 100;
        const long ms = zoneStepMs(k) * pct / 100;
        if (ms > fromMs && ms <= toMs) gfx1->fillRect(x, y, ZONE_SQ, ZONE_SQ, BLACK);
      }
}

/**
 * @brief Turn On LED (Exposure)
 * Controls the UV LED exposure for the current layer.
 * Also handles button inputs (Pause, Cancel) during exposure.。
 */
void turn_on_LED(){
  long ExposureMillis;
  if(current_layer <= Base_Layer)
    ExposureMillis = Base_Exposure * 1000;   // base layers: whole seconds -> ms
  if(current_layer > Base_Layer && current_layer <= Base_Layer + Transition_Layer){
    // 0.17 0-3: ramp in DECISECONDS from Base (x10) down to Regular (already ds).
    // Transition_Exposure is seeded to Base_Exposure*10 at print start / resume.
    float a = (float)(Base_Exposure * 10 - Regular_Exposure);
    int b = Transition_Layer + 1;
    float c = a / (float)b;
    Transition_Exposure -= c;
    ExposureMillis = (long)(Transition_Exposure * 100);   // deciseconds -> ms
  }
  if(current_layer > Base_Layer + Transition_Layer)
    ExposureMillis = Regular_Exposure * 100;   // regular layers: deciseconds -> ms
  // Zone test: the plate gets the full base exposure in every layer (a corner that
  // fails must be a square's result, not a plate that let go), the squares their ladder.
  const bool zoneTest = zoneTestModel();
  const bool zoneLadder = zoneTest && current_layer > ZONE_PLATE_LAYERS;
  if (zoneTest) ExposureMillis = zoneLadder ? zoneStepMs(0) : Base_Exposure * 1000L;
  // Even light: regular layers only, the first ones keep their full time for adhesion.
  const bool evenLight = evenLightEnabled && !zoneTest && current_layer > Base_Layer + Transition_Layer;
  long zoneDone = 0;                  // ms of the exposure already blacked out

  // Wait before exposure (resin profile, V 12-08): the plate has settled at the
  // layer height; a thick resin gets time to flow back under it before the light
  // comes on. The wait runs inside this loop, so buttons, HTTP, Pause and Stop
  // behave exactly as during exposure, and the exposure is timed from the moment
  // the light comes on - the wait never eats into it.
  const unsigned long waitMs = (unsigned long)preExposureWaitDs * 100UL;
  // Unsigned from here on: a bad setting giving a negative exposure must still
  // end the loop at once, as the old signed comparison did.
  const unsigned long expMs = ExposureMillis > 0 ? (unsigned long)ExposureMillis : 0;
  exposureWaiting = (waitMs > 0);   // already set by the caller before its label redraw
  waitingExposureMs = expMs;

  startTime = millis();
  Duration = 0;
  startTime2 = millis();
  // Countdown bookkeeping - the dashboard shows "Curing · Ns" from these.
  // Laukimo ivertis (pauze/stabdymas) yra atskiras skaicius - jo NEPERRASOM.
  // Pauze paspaudus leidziantis, iki pauzes tasko praeina dar visas sluoksnis, ir
  // zmogus visa ta laika turi matyti VIENA mazejanti skaiciu (V 08-18).
  // The wait and the exposure count down separately ("Waiting · 3s", then
  // "Curing · 14s"), so the wait publishes its own phase first.
  if (current_state != 4 && current_state != 5) {
    phaseStartMs = startTime;
    phaseTotalMs = exposureWaiting ? waitMs : expMs;
    phaseWaitStage = "";
  }
  bool lit = false;
  unsigned long litAt = 0;

  while ((!lit || millis() - litAt <= expMs) && !print_canceled){
    Duration = millis()-startTime;
    Duration2 = millis()-startTime2;
    if (!lit && (unsigned long)Duration >= waitMs) {
      lit = true;
      litAt = millis();
      digitalWrite(LED, uvLedEnabled ? HIGH : LOW);
      if (uvLedEnabled && expMs > 0) {
        if (!uvOffTimer) {
          esp_timer_create_args_t targs = {};
          targs.callback = uvOffTimerCb;
          targs.name = "uvoff";
          esp_timer_create(&targs, &uvOffTimer);
        }
        if (uvOffTimer) {
          esp_timer_stop(uvOffTimer);   // may not be armed; harmless
          esp_timer_start_once(uvOffTimer, (uint64_t)expMs * 1000ULL);
        }
      }
      if (evenLight) evenLightStart(litAt, expMs);
      if (exposureWaiting) {
        exposureWaiting = false;
        if (current_state == 1) {            // not when a pause/stop already took over
          phaseStartMs = litAt;
          phaseTotalMs = expMs;
          screen1111_state();                // back to "UV Curing..."
        }
      }
    }

    if (zoneLadder && lit) {
      const long ms = millis() - litAt;
      if (ms > zoneDone) { zoneBlank(zoneDone, ms); zoneDone = ms; }
    }
    evenLightTick();
    // The zone test is a measurement: no HTTP at all while its squares are lit.
    const bool zoneQuiet = lit && zoneLadder;

    // Service HTTP while the LED burns. The exposure counts wall time, so
    // this costs it nothing - but without it the dashboard stalled until the
    // next between-phase window, up to a full base exposure (~35 s), which
    // read as "the page hung" (user finding). Same SD safety as the
    // between-phase windows: every SD-touching endpoint answers 409 while
    // the printer is busy.
    #if ENABLE_NETWORK
    if (!zoneQuiet) network_service_http();   // HTTP only - no MQTT/Connect timeouts in here

    // 0-22 print saver: while dimmed (or on the waking press) the handlers
    // below must not see the buttons - a blind press may never pause/cancel.
    if (printSaverTick()) {
      Duration2 = 0;
      startTime2 = millis();
      continue;
    }
    #endif

    // Check button inputs every 500ms
    if (Duration2 >= 500 && digitalRead(buttonUp) == LOW && screen == 1111 && print_canceled == false && print_paused == false){
      screen1111UP();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonDown) == LOW && screen == 1111 && print_canceled == false && print_paused == false){
      screen1111DOWN();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonOK) == LOW && printing_item_updown == 1 && screen != 11111 && print_canceled == false && print_paused == false){
      screen11111();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonOK) == LOW && printing_item_updown == 0 && screen != 11112 && print_canceled == false && print_paused == false){
      screen11112();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonBack) == LOW && screen == 11111){
      screen1111();
      screen1111_state();
      screen1111UP();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonBack) == LOW && screen == 11112){
      screen1111();
      screen1111_state();
      screen1111DOWN();
      Duration2 = 0;
      startTime2 = millis();
    }
    if (Duration2 >= 500 && digitalRead(buttonOK) == LOW && screen == 11111){
      screen1111();
      const int wasPhase = current_state;   // ka pertraukiam (zr. publishStopEstimate)
      current_state = 4;
      screen1111_state();
      gfx2->fillRect(136, 12, 16, 16, 0x8410);
      gfx2->fillRect(136, 52, 6, 16, 0x8410);
      gfx2->fillRect(146, 52, 6, 16, 0x8410);
      gfx2->drawRoundRect(128, 4, 32, 32, 3, 0x8410);
      print_canceled = true;
      publishStopEstimate(wasPhase);   // kada sustos - nuo pirmos sekundes
      Duration2 = 0;
      startTime2 = millis();
    }  
    if (Duration2 >= 500 && digitalRead(buttonOK) == LOW && screen == 11112){
      screen1111();
      const int wasPhase = current_state;   // ka pertraukiam (zr. publishPauseEstimate)
      current_state = 5;
      screen1111_state();
      screen1112();
      gfx2->fillRect(136, 12, 16, 16, 0x8410);
      gfx2->fillTriangle(136, 52, 136, 68, 152, 60, 0x8410);
      gfx2->drawRoundRect(128, 44, 32, 32, 3, 0x8410);
      print_paused = true;
      publishPauseEstimate(wasPhase);   // kada sustos apziurai - nuo pirmos sekundes
      Duration2 = 0;
      startTime2 = millis();
    }   
  }
  evenLightTick();   // a long answer may have run past the end: count that delay too
  evenOn = false;
  if (uvOffTimer) esp_timer_stop(uvOffTimer);  // don't let it fire into the next phase
  digitalWrite(LED, LOW);
  // A canceled exposure leaves its countdown mid-flight. Zeroing it stopped the
  // dead number from showing, but it also left the whole "Stopping" wait without
  // one - and the wait is the moment a person most wants to know how long
  // (V 08-17: "man svarbu aplamai kada sustos"). So publish OUR estimate instead:
  // how long the plate needs to reach its parking height, which is the same
  // arithmetic lift_finished_print() does - distance over speed - just started a
  // little earlier. That lift recomputes it exactly when it begins, so the number
  // only sharpens.
  // Faze cia zinoma is anksto: si eilute pasiekiama TIK ka tik pasibaigus
  // ekspozicijai, tad pertraukem butent ja (1). `current_state` klausti negalima -
  // nutraukimas ji jau pasistate i 4 (auditas 09-01).
  if (print_canceled) publishStopEstimate(1);   // zr. Motor.ino
  exposureWaiting = false;   // a stop during the wait ends it too
  if (uvLedEnabled && lit) uvLedSessionMs += millis() - litAt;  // LED aging: count lit time only
}
