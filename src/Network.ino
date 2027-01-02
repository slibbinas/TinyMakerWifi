/**
 * @file Network.ino
 * @brief WiFi connectivity + model upload for TinyMaker firmware v1.0.2
 *
 * Adds:
 *  - WiFiManager captive portal ("TinyMaker-Setup" AP on first boot)
 *  - mDNS: http://tinymaker.local
 *  - Minimal OctoPrint API emulation so PrusaSlicer "Send to printer" works:
 *      GET  /api/version      -> connection test
 *      POST /api/files/local  -> multipart file upload (streamed to SD)
 *  - POST /upload             -> same handler, for curl / UVtools testing
 *  - Universal ZIP/SL1 unpacker: extracts *.png layers to /<ModelName>/1.png..N.png
 *    (handles both UVtools "1.png.." and PrusaSlicer "name00000.png.." numbering)
 *
 * INTEGRATION (two edits in TinyMaker_Firmware_v1_0_2.ino):
 *  1. setup(): insert  network_setup();  just BEFORE the final  screen1();
 *  2. loop():  insert  server.handleClient();  as the FIRST line of loop()
 *
 * SAFETY: server.handleClient() is only ever called from loop(). The print
 * process lives entirely inside loop()'s case 111 block and never returns
 * until finished, so uploads physically cannot touch the shared SPI bus
 * (SD + both LCDs) while printing. No mutexes needed by design.
 */

// Compile-time switch: define ENABLE_NETWORK 0 in the main .ino to build
// the firmware without any network code (original behavior, ~50KB+ RAM freed).
#ifndef ENABLE_NETWORK
#define ENABLE_NETWORK 1
#endif
#if ENABLE_NETWORK


#include <WiFi.h>
#include <WiFiManager.h>   // tzapu, v2.0.x
#include <ESPmDNS.h>
#include <WebServer.h>
#include <Update.h>        // web /update firmware flashing
#include <ArduinoOTA.h>    // PlatformIO espota uploads
#include <WiFiClientSecure.h> // HTTPS to GitHub for version check + self-update
#include <HTTPClient.h>       // fetch version.txt
#include <uri/UriBraces.h>   // /lib/{} - slicerio failai is korteles (0.17 SL-mod)
#include "tm_pure.h"     // grynos funkcijos - be Arduino tipu, testuojamos ant PC
#include "update_pubkey.h"   // public key: firmware self-update signature (0.18)
#include <mbedtls/pk.h>      // ECDSA-P256 verify of the update signature
#include <mbedtls/sha256.h>  // hash the signed message + stream the firmware
#include <mbedtls/base64.h>  // decode the base64 signature from the manifest
#include <esp_wifi.h>      // esp_wifi_restore() for reliable credential erase
#include <Preferences.h>   // forcePortal flag (survives reboot)
#include "mbedtls/sha256.h"  // three.js SD kopijos turinio patikra
#include <PubSubClient.h>
#include "mbedtls/sha256.h" // anonymous stats id (hash of the efuse MAC)
#include "dashboard_html_gz.h" // gzipped web/dashboard.html (gen_dashboard_gz.py)

bool networkRuntimeEnabled() {
  return wifiEnabled || wifiTemporarilyEnabled;
}

bool webDashboardRuntimeEnabled() {
  return webDashboardEnabled || webDashboardTemporarilyEnabled;
}

// 0-28: SD content revision - bumped whenever the SD inventory changes on
// the printer's side (upload/import finished, item deleted, boot animation
// installed/removed). Rides along in /api/status so every open dashboard
// notices out-of-band changes (PrusaSlicer upload, another device, the
// printer itself) and reloads its list instead of waiting for a page reload.
// (sdRev itself lives in TinyMaker.ino - Folder.ino bumps it too, and the
// .ino concatenation order is TinyMaker, Folder, ..., Network.)

// Web control gate (since 0.12.0 the dashboard is view-only when it is off):
// state-changing browser/API actions - print control, SD delete, config,
// VAT refill, firmware - return 403; viewing, status polling and the
// PrusaSlicer/UVtools model upload keep working. WiFi off still kills all.
bool rejectIfBusy() {
  if (!printerBusy()) return false;
  sendApiError(409, "printer busy");
  return true;
}

// Where the printer checks for a newer firmware (self-update, "Install latest").
// update.json is a signed manifest: {"version","sha256","sig"} (see release.py).
// OTA_VERSION_URL is kept only to derive the release directory (otaTrustedBase)
// and so older references still resolve; the self-update no longer reads it.
#define OTA_VERSION_URL  "https://slibbinas.github.io/TinyMakerWifi/version.txt"
#define OTA_MANIFEST_URL "https://slibbinas.github.io/TinyMakerWifi/update.json"
#define STATS_PING_URL  "https://tinymaker-stats.slibbinas.workers.dev/ping"
#define CRASH_PING_URL  "https://tinymakerwifi.com/crash"   // anonymous crash telemetry (feedback worker, opt-out)

WebServer server(80);

// #95 CSRF: irodymas, kad rasymo uzklausa ateina IS MUSU pulto, o ne is
// svetimo puslapio, kuri vartotojas tuo metu atsidare. multipart/form-data yra
// CORS-safelisted, tad be sios patikros bet kuri svetaine galejo tyliai
// POST'inti i printeri LAN'e - o su /api/lib/three tai reikstu nuolatini kodo
// vykdyma pulte (auditas 08-12, issue #95).
//
// Dvi salygos, ne viena: Connect UI veikia MUSU puslapio viduje ir kreipiasi i
// API savo kodu, be musu antrastes - ji islaiko Origin patikra. Svetimas
// puslapis nepraeina nei vienos: antrastes jis neprides (reiketu preflight, o
// i OPTIONS printeris neatsako), o Origin tures savo.
bool requestFromOwnUi() {
  // SVETIMAS Origin atmetamas VISADA, net su musu antraste: taip taisykle lieka
  // vienareiksme ("is musu puslapio ar ne"), o ne dvieju keliu kombinacija.
  if (server.hasHeader("Origin")) {
    String o = server.header("Origin");
    int p = o.indexOf("://");
    if (p >= 0) o = o.substring(p + 3);
    if (!server.hasHeader("Host") || o != server.header("Host")) return false;
    return true;                     // musu pats puslapis (ir Connect UI jame)
  }
  // Origin nera: ne narsykles uzklausa. Praleidziam tik su musu antraste -
  // ja prideda pultas ir musu pacio irankiai.
  return server.hasHeader("X-TinyMaker");
}

bool rejectIfWebControlOff() {
  if (!webDashboardRuntimeEnabled()) {
    sendApiError(403, "web control is off - enable it on the printer (System > Advanced)");
    return true;
  }
  if (server.method() != HTTP_GET && !requestFromOwnUi()) {
    sendApiError(403, "request must come from the printer's own dashboard");
    return true;
  }
  return false;
}

// No SD reads / model changes while a print is running. Same shape as above.
Preferences netPrefs;
// WIFI-multi state (see network_setup)
#define WIFI_SAVED_MAX 3
String wifiSavedSsid[WIFI_SAVED_MAX];
String wifiSavedPass[WIFI_SAVED_MAX];
uint32_t wifiSavedUsed[WIFI_SAVED_MAX];   // larger = used more recently; 0 = empty slot
bool wifiApSticky = false;                // NVS: boot into Own WiFi
String wifiApPass;
WiFiClient mqttNet;
PubSubClient mqttClient(mqttNet);
// NOTE: no global 'UNZIP zip;' here! The UNZIP object is ~40 KB - declared
// globally it lands in static .bss and overflows WROOM's DRAM segment
// (verified: "region dram0_0_seg overflowed"). It is heap-allocated inside
// unpackModelToEmptyDir() only for the duration of unpacking.

// Upload state
File uploadFile;
String uploadPath;      // e.g. "/Benchy.sl1"
String modelName;       // e.g. "Benchy"
bool uploadOk = false;
bool uploadRejected = false;
File previewUploadFile;
String previewUploadName;
String previewUploadPath;
String previewUploadTmpPath;
String previewUploadOld;    // senos kartos miniatiura, trinama pabaigoje
bool previewUploadOk = false;
bool previewUploadRejected = false;
unsigned long otaShownBytes = 0;   // progress counter (upload + web OTA)
long otaTotalBytes = 0;            // web OTA: Content-Length, for the progress bar
unsigned long mqttLastAttemptMs = 0;
unsigned long mqttLastPublishMs = 0;
unsigned long mqttBackoffMs = 10000;   // reconnect interval; grows 10s -> 5min while the broker is down
bool mqttDiscoverySent = false;

extern unsigned long whitePixelsAccum;
extern bool countPixelsMode;
extern bool estimateCancelReq;
void *myOpen(const char *filename, int32_t *size);
void myClose(void *handle);
int32_t myRead(PNGFILE *handle, uint8_t *buffer, int32_t length);
int32_t mySeek(PNGFILE *handle, int32_t position);
void PNGDraw(PNGDRAW *pDraw);

// The ZIP/SL1 conversion pipeline (zip callbacks, layerIndexFromEntry,
// safeModelName, importZipModel) lives in Import.ino - outside the network
// guard - so the on-device "import from SD" flow works with
// ENABLE_NETWORK=0. The upload handlers below reuse it.

// ===================================================================================
// HTTP upload handlers
// ===================================================================================

// SdFat calls the volume open from the moment it was mounted, card or no card, and
// opening "/" does not touch it either. Hence the question to the card itself
// (its CSD register, twice - one glitch is not a loss): a card that lost contact or
// power does not answer it, and is mounted again here - as the printer's own Print
// menu always did. A mounted card is left alone while busy: a print or an unpack owns
// the bus and its open files.
// lost stays set until a mount succeeds. A failed SD.begin() leaves the old volume
// behind with the card type cleared, and SdFat then turns block numbers into byte
// addresses: a card that answers again must not be used before a full mount, so
// the dead one is dropped (sdDrop) and every SD.open/remove/rename fails until then,
// the printer's own menus included.
bool sdCardReady() {
  static bool lost = false;
  if (SD.vwd()->isOpen()) {
    if (printerBusy()) return true;
    csd_t csd;
    SdSpiCard *card = SD.card();
    if (!lost && card->type() && (card->readCSD(&csd) || card->readCSD(&csd))) return true;
    lost = true;
  }

  if (!sdMount()) return false;
  if (lost) {
    lost = false;
    sdLostAt = millis() | 1;
    sdRev++;
    DBGLN("SD card lost contact, mounted again");
  }
  return true;
}

String uint64Json(uint64_t value) {
  char buf[24];
  snprintf(buf, sizeof(buf), "%llu", (unsigned long long)value);
  return String(buf);
}

bool sdCardUsage(uint64_t &totalBytes, uint64_t &freeBytes) {
  totalBytes = 0;
  freeBytes = 0;
  if (!sdCardReady()) return false;

  FatVolume *vol = SD.vol();
  if (!vol) return false;

  int32_t freeClusters = vol->freeClusterCount();
  if (freeClusters < 0) return false;

  uint64_t bytesPerCluster = (uint64_t)vol->blocksPerCluster() * 512ULL;
  totalBytes = (uint64_t)vol->clusterCount() * bytesPerCluster;
  freeBytes = (uint64_t)freeClusters * bytesPerCluster;
  return totalBytes > 0;
}

String limitedUploadArg(const char *name, uint16_t maxLen) {
  String v = server.arg(name);
  v.trim();
  if (v.length() > maxLen) v = v.substring(0, maxLen);
  return v;
}

// SD-backup presence cache for /api/config (see configJson).
bool sdBackupCacheValid = false;
bool sdBackupCachePresent = false;
uint32_t sdBackupCacheEpoch = 0;

void refreshSdBackupCache() {
  sdBackupCachePresent = sdCardReady() && sdBackupExists();
  sdBackupCacheEpoch = sdBackupCachePresent ? sdBackupSavedEpoch() : 0;
  sdBackupCacheValid = true;
}

// Streaming part - called repeatedly with chunks of the multipart body
/* „Kazkas man siuncia faila" - vienintelis budas ANTRAM irenginiui tai suzinoti.
   Priimdamas baitus printeris didziaja laiko dali neatsakineja, bet tarpais tarp
   gabalu speja atsakyti - ir iki siol tuose tarpuose sakydavo „Idle, laisvas".
   Telefonas is to darydavo teisinga isvada apie neteisinga dalyka: zinute
   „printeris neatsako" atsirasdavo, dingdavo ir vel atsirasdavo (V 08-19: tris
   mirktelejimai; pedsakas rodo tris tylos-atsakymo ciklus).
   Laiko zyme, o ne vien veliavele: nutrukus rysiui vidury siuntimo UPLOAD_FILE_END
   niekada neateina, ir veliavele liktu kaboti amzinai. Penkios sekundes be gabalo
   reiskia, kad siuntimo nebera. */
uint32_t uploadRxAt = 0;        // millis() paskutinio priimto gabalo; 0 = nepriimam
String   uploadRxName = "";

/* Kiek zyme laikosi po paskutinio gabalo. Ne „kol baigsis siuntimas": sliceris
   siuncia du kartus is eiles (perziuros kesas, tada modelis), ir printeris atsako
   butent tame tarpe - ismatuota ~5 s (V pedsakas 08-19). Tad langas turi buti uz ji
   ilgesnis, kitaip tarpas vel praneštu „laisvas". Kartu tai ir savaiminis atsistatymas,
   jei rysys nutruko vidury siuntimo ir UPLOAD_FILE_END niekada neatejo. */
#define RX_QUIET_MS 9000

bool uploadReceiving() {
  return uploadRxAt != 0 && (uint32_t)(millis() - uploadRxAt) < RX_QUIET_MS;
}

void handleUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();   // a refused upload still arrives in full, in the middle of a layer

  if (up.status == UPLOAD_FILE_START) {
    /* Zymima IS KARTO ir net tada, kai ikelimas bus atmestas: kunas vis tiek
       plaukia per tinkla, printeris vis tiek tyli, ir antram irenginiui tyla
       atrodo lygiai taip pat. */
    uploadRxAt = millis();
    uploadRxName = safeModelName(up.filename);
    modelName = uploadRxName;                    // ta pati reiksme, be antros alokacijos
    uploadPath = "/.tm_upload_" + String((uint32_t)millis()) + ".zip";
    uploadOk = false;
    uploadRejected = false;
    otaShownBytes = 0;

    if (printerBusy()) {
      uploadRejected = true;
      DBGLN("Upload rejected: printer busy");
      return;
    }

    if (!sdCardReady()) {
      uploadRejected = true;
      DBGLN("Upload rejected: SD card unavailable");
      netMessage("Upload blocked", "No SD card");
      return;
    }

    SD.remove(uploadPath.c_str());
    uploadFile = SD.open(uploadPath.c_str(), FILE_WRITE);
    if (!uploadFile) {
      uploadRejected = true;
      DBGLN("Upload rejected: cannot open SD file");
      netMessage("Upload blocked", "SD write failed");
      return;
    }

    DBG("Upload start: %s\n", uploadPath.c_str());
    // Title + model name + a real progress bar: Content-Length covers the whole
    // multipart body, but the boundary+headers overhead is a few hundred bytes
    // on megabytes of .zip - close enough. Line2 keeps the model name, and a
    // grow-only bar needs no clearing, so nothing here can flicker.
    otaTotalBytes = server.clientContentLength();
    netProgressStart("Receiving model:", modelName.c_str());
  }
  else if (up.status == UPLOAD_FILE_WRITE) {
    uploadRxAt = millis();          // pries `uploadRejected`: baitai plaukia ir tada
    if (uploadRejected) return;
    if (uploadFile) uploadFile.write(up.buf, up.currentSize);
    if (up.totalSize - otaShownBytes >= 262144) { // redraw every 256 KB - drawing while flash/SD writes run corrupts SPI pixels (orange streaks, user finding)
      otaShownBytes = up.totalSize;
      netProgressBar(up.totalSize, otaTotalBytes);
    }
  }
  else if (up.status == UPLOAD_FILE_END) {
    /* Zymes cia SAMONINGAI nenuimam - ji nusileidzia pati po RX_QUIET_MS.
       Priezastis isaiskejo tik ant gelezies (08-19): sliceris siuncia DU kartus is
       eiles - pirma perziuros kesa, paskui modeli - ir printeris atsako butent tame
       tarpe. Nuimta is karto zyme reikstu, kad tas tarpas vel praneštu „Idle,
       laisvas", o telefonas vel mirktelėtų. Tolesnis ispakavimas savo snacka pasiima
       pats (sdJob), tad dvi zinutes nesivarzo. */
    uploadRxAt = millis();
    if (uploadRejected) return;
    if (uploadFile) { uploadFile.close(); uploadOk = true; }
    DBG("Upload done: %u bytes\n", up.totalSize);
  }
  else if (up.status == UPLOAD_FILE_ABORTED) {
    uploadRxAt = 0;
    if (uploadFile) uploadFile.close();
    SD.remove(uploadPath.c_str());
  }
}

// Final part - runs once after the whole request body is received
void finishUpload() {
  if (uploadRejected) {
    uploadRejected = false;
    uploadOk = false;
    if (printerBusy()) {
      server.send(409, "application/json", "{\"error\":\"printer busy\"}");
      return;
    } else {
      server.send(503, "application/json", "{\"error\":\"sd card unavailable\"}");
      netMessage("Upload blocked", "No SD card");
    }
    delay(1500);
    restoreIdleScreen();
    return;
  }

  if (uploadOk) {
    String dest = "/" + modelName;
    bool existingPath = sdPathExists(dest);
    bool existingModel = existingPath && validPrintableModel(modelName);
    String action = limitedUploadArg("action", 16);
    if (server.uri() == "/api/files/local" && action.length() == 0) {
      action = "replace";
    }

    if (existingPath && action != "replace" && action != "rename") {
      String out = "{\"ok\":false,\"error\":\"model already exists\",\"conflict\":true,\"name\":\"";
      out += jsonEscape(modelName);
      out += "\",";
      if (existingModel) appendModelCompareJson(out, "existing", modelName);
      else out += "\"existing\":null";
      out += ",";
      appendZipCompareJson(out, "incoming", uploadPath.c_str());
      out += "}";
      SD.remove(uploadPath.c_str());
      uploadOk = false;
      server.send(409, "application/json", out);
      netMessage("Upload blocked", "Model exists");
      delay(1500);
      restoreIdleScreen();
      return;
    }

    ModelImportOptions options;
    options.replace = action == "replace";
    options.autoRename = action == "rename";
    options.source = limitedUploadArg("source", 24);
    if (options.source.length() == 0) options.source = "dashboard_upload";
    options.connectPublicId = limitedUploadArg("connect_public_id", 32);
    options.connectUrl = limitedUploadArg("connect_url", 160);
    options.originalCredits = limitedUploadArg("original_credits", 160);
    options.licenseName = limitedUploadArg("license", 32);
    if (server.hasArg("resin_ml")) {
      options.resinKnown = true;
      options.resinMl = server.arg("resin_ml").toDouble();
    }

    // Deferred (1-33): the unpack takes minutes and used to run right here,
    // inside the handler - freezing every other browser and leaving the
    // uploader guessing from timeouts. Queue it for the idle loop (sdJobRun):
    // answer the client now, dashboards follow via /api/status sdJob and the
    // finished model announces itself through sdRev (0-28). The slicer's
    // "sent" therefore appears while the printer is still unpacking - the
    // model shows up in the list when the import lands.
    sdJobImportOptions = options;
    sdJobZipPath = uploadPath;
    sdJobName = modelName;
    sdJobKind = "import";   // set last - this flips printerBusy() on
    uploadOk = false;
    String out = "{\"ok\":true,\"queued\":true,\"name\":\"";
    out += jsonEscape(modelName);
    out += "\"}";
    server.send(201, "application/json", out);
    return;   // no screen1() - the job draws its progress and restores the UI
  }
  DBGLN("Upload finished with nothing to import");
  server.send(500, "application/json", "{\"error\":\"upload failed\"}");
  netMessage("Upload FAILED", modelName.c_str());
  delay(1500);
  // Redraw UI - upload messages overwrote whatever screen was shown.
  restoreIdleScreen();
}

void handlePreviewUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();

  if (up.status == UPLOAD_FILE_START) {
    previewUploadName = server.arg("name");
    String previewType = server.arg("type");
    // "s" = smooth: 0.17 piesejo karta. Sena bevarde karta lieka SD, bet
    // nebeskaitoma - kitaip jau perziureti modeliai amzinai rodytu kampuota
    // voxelini vaizda (V 08-12).
    previewUploadOld = "";
    if (previewType == "05") {
      previewUploadPath = "/" + previewUploadName + "/preview05s.png";
      previewUploadOld  = "/" + previewUploadName + "/preview05.png";
    } else if (previewType == "1") {
      previewUploadPath = "/" + previewUploadName + "/preview1s.png";
      previewUploadOld  = "/" + previewUploadName + "/preview1.png";
    } else if (previewType == "ico") {
      // Saraso piktograma: 56x56 PNG, ~4 KB. Guli PRIE MODELIO, ne narsykleje - tad
      // ta pati mato ir telefonas, ir kompiuteris, ir naujas langas (V 2026-08-30).
      previewUploadPath = "/" + previewUploadName + "/icon.png";
    } else previewUploadPath = "/" + previewUploadName + "/preview.png";
    // Senoji miniatiura trinama TIK pavykus irasyti nauja (zr. UPLOAD_FILE_END):
    // cia vardas dar nepatikrintas (name=../X taikytusi i svetima aplanka), o
    // apsaugu blokas dar nepraeitas - trynimas galejo vykti vidury spaudinio
    // ant tos pacios SPI magistrales (auditas 08-12).
    previewUploadTmpPath = previewUploadPath + ".tmp";
    previewUploadOk = false;
    previewUploadRejected = false;

    if (printerBusy() || !webDashboardRuntimeEnabled() || !sdCardReady() ||
        !validPrintableModel(previewUploadName) || !requestFromOwnUi()) {   // #95
      previewUploadRejected = true;
      return;
    }

    SD.remove(previewUploadTmpPath.c_str());
    previewUploadFile = SD.open(previewUploadTmpPath.c_str(), FILE_WRITE);
    if (!previewUploadFile) {
      previewUploadRejected = true;
      return;
    }
  }
  else if (up.status == UPLOAD_FILE_WRITE) {
    if (previewUploadRejected) return;
    // Piktogramai uztenka 32 KB (tikroji ~4 KB): be atskiros ribos ji galetu teisetai
    // uzimti puse megabaito kortelėje (auditas 08-30).
    if (up.totalSize > (previewUploadPath.endsWith("/icon.png") ? 32768u : 524288u)) {
      previewUploadRejected = true;
      if (previewUploadFile) previewUploadFile.close();
      SD.remove(previewUploadTmpPath.c_str());
      return;
    }
    if (previewUploadFile) previewUploadFile.write(up.buf, up.currentSize);
  }
  else if (up.status == UPLOAD_FILE_END) {
    if (previewUploadRejected) return;
    if (previewUploadFile) {
      previewUploadFile.close();
      String backupPath = previewUploadPath + ".bak";
      SD.remove(backupPath.c_str());
      bool hadPreview = SD.exists(previewUploadPath.c_str());
      if (hadPreview && !SD.rename(previewUploadPath.c_str(), backupPath.c_str())) {
        SD.remove(previewUploadTmpPath.c_str());
        previewUploadRejected = true;
        return;
      }
      previewUploadOk = SD.rename(previewUploadTmpPath.c_str(), previewUploadPath.c_str());
      if (previewUploadOk) {
        if (hadPreview) SD.remove(backupPath.c_str());
        // Nauja karta vietoje - senoji nebeskaitoma, tad tik uzima vieta.
        if (previewUploadOld.length()) SD.remove(previewUploadOld.c_str());
      } else {
        if (hadPreview) SD.rename(backupPath.c_str(), previewUploadPath.c_str());
        SD.remove(previewUploadTmpPath.c_str());
        previewUploadRejected = true;
      }
    }
  }
  else if (up.status == UPLOAD_FILE_ABORTED) {
    if (previewUploadFile) previewUploadFile.close();
    SD.remove(previewUploadTmpPath.c_str());
  }
}

void finishPreviewUpload() {
  if (previewUploadRejected) {
    previewUploadRejected = false;
    previewUploadOk = false;
    if (printerBusy()) sendApiError(409, "printer busy");
    else if (!webDashboardRuntimeEnabled()) sendApiError(403, "web control is off - enable it on the printer (System > Advanced)");
    else if (!sdCardReady()) sendApiError(503, "sd card unavailable");
    else if (!validPrintableModel(previewUploadName)) sendApiError(404, "model not found");
    else sendApiError(400, "preview upload failed");
    return;
  }

  if (!previewUploadOk) {
    sendApiError(400, "preview upload failed");
    return;
  }

  previewUploadOk = false;
  sendApiOk("\"preview\":true");
}

// 0-19: the active model's preview PNG, snapshotted to RAM at print start so
// a browser opened mid-print (new phone, reload) still gets an image while
// the SD bus feeds the print. Captured from the print-arm block and freed at
// the single print-exit point - both hooks live in TinyMaker.ino.
uint8_t *previewCacheBuf = nullptr;
size_t previewCacheLen = 0;
String previewCacheModel;

void freePreviewCache() {
  if (previewCacheBuf) { free(previewCacheBuf); previewCacheBuf = nullptr; }
  previewCacheLen = 0;
  previewCacheModel = "";
}

// slackBytes: contiguous-heap reserve required on top of the file size (print
// start: 30 KB, plenty idle-ish; the mid-print re-capture after a notify uses
// 16 KB - enough for the ~12 KB status-JSON String, the largest remaining
// mid-print allocation). Never mounts the card: the print start has just checked it,
// and mid-print the shared VSPI bus must be left alone - if the card errored, SD.open
// below just fails and the cache stays empty.
// The saved 3D render does not depend on the layer height: the dashboard draws
// the model from the source slices, so the same picture is right whatever resin
// is loaded. Prefer the file rendered at this height, but take the other one
// rather than none - switching resin used to blank the picture on 8 of the 12
// models on this card and force a full re-render for an image that cannot
// differ (measured 08-16). Empty return = neither exists.
File openModelRender(const String &name) {
  // Antra eilute sudedam tik jei pirmos nepakako: si funkcija pasiekiama ir
  // spausdinant (Telegram re-capture), tad be reikalo nealokuojam (audit 08-16).
  bool tall = (Layer_Height > 0.06);
  File f = SD.open(("/" + name + (tall ? "/preview1s.png" : "/preview05s.png")).c_str());
  if (!f) f = SD.open(("/" + name + (tall ? "/preview05s.png" : "/preview1s.png")).c_str());
  return f;   // invalid = neither exists
}

void capturePreviewCache(size_t slackBytes) {
  freePreviewCache();
  String name = String(foldersel_long);
  if (!name.length()) return;
  // Same pick as the serve path below: either saved render (the picture does
  // not depend on the layer height), legacy single preview as the fallback.
  File f = openModelRender(name);
  if (!f) f = SD.open(("/" + name + "/preview.png").c_str());   // slicer'io, kaip ir buvo
  // Paskutine atsarga: saraso piktograma. Modelis, spausdintas is karto (Print
  // paspaustas pries 3D perziuros pabaiga), didziojo renderio SD neturi, tad be
  // sios eilutes spausdinant jokio paveikslelio - nei pulte, nei Chrome pletinyje
  // - nes ico is SD spausdinant neatiduodama (rejectIfBusy). ~4 KB, telpa i RAM
  // kaip ir didysis renderis; serve path'as (type != "ico") ja atiduoda is RAM.
  if (!f) f = SD.open(("/" + name + "/icon.png").c_str());
  if (!f) return;
  size_t sz = f.size();
  // No PSRAM on the WROOM: cap the snapshot and require slack in the largest
  // free block (slackBytes, see above). Calibrated on hardware: real renders
  // are 66-74 KB and idle maxAllocHeap sits ~110 KB, so a bigger print-start
  // slack would silently reject every preview. Mid-print TLS notifies
  // (low-resin warn/stop, 0.17 #40) free this cache before sending - see
  // telegramNotify(). Too big / too tight -> silently no cache, the endpoint
  // answers 409 as before.
  if (sz == 0 || sz > 120 * 1024 || ESP.getMaxAllocHeap() < sz + slackBytes) { f.close(); return; }
  previewCacheBuf = (uint8_t *)malloc(sz);
  if (!previewCacheBuf) { f.close(); return; }
  size_t got = 0;
  while (got < sz) {
    int n = f.read(previewCacheBuf + got, sz - got > 512 ? 512 : sz - got);
    if (n <= 0) break;
    got += n;
  }
  f.close();
  if (got != sz) { freePreviewCache(); return; }
  previewCacheLen = sz;
  previewCacheModel = name;
}

// Wait until the browser can take the next piece (up to 2 KB) of a long answer. A plain
// write blocks for as long as the WiFi is slow; here the layer being exposed keeps
// getting its even light meanwhile. false = the browser is gone or stuck.
static const size_t NET_PIECE = 2048;   // fits the room select() promises (TCP_SNDLOWAT)
bool netRoom() {
  WiFiClient client = server.client();
  const unsigned long since = millis();
  while (client.connected() && millis() - since < HTTP_MAX_SEND_WAIT) {
    evenLightTick();
    const int fd = client.fd();
    if (fd < 0) return false;
    fd_set w;
    FD_ZERO(&w);
    FD_SET(fd, &w);
    struct timeval tv = {0, 10000};
    if (select(fd + 1, nullptr, &w, nullptr, &tv) > 0) return true;
  }
  return false;
}

// Cut short when the browser is gone or stuck: the page it got is then shorter than announced,
// and the server closes the connection.
static void sendPieces(const uint8_t *data, size_t len) {
  WiFiClient client = server.client();
  while (len > 0 && netRoom()) {
    const size_t n = client.write(data, min(len, NET_PIECE));
    if (n == 0) break;
    data += n;
    len -= n;
  }
}

void handleApiFileModelPreview() {
  // 0-19: while printing, the active model's preview is served from the RAM
  // snapshot - no SD touch, so the no-SD-reads-mid-print rule still holds.
  // The type arg is ignored here: one snapshot is taken per print, and the
  // picture is the same model at any layer height (see openModelRender).
  // Other models (or no snapshot) fall through to the 409.
  // ISSKYRUS piktograma: ji kito dydzio ir kitos paskirties, o cia gulintis didysis
  // renderis narsykleje uzsikabintu PARAI po piktogramos adresu (auditas 08-30).
  if (printerBusy() && previewCacheBuf && server.arg("type") != "ico" &&
      server.arg("name") == previewCacheModel) {
    server.sendHeader("Cache-Control", "max-age=86400");
    server.setContentLength(previewCacheLen);
    server.send(200, "image/png", "");
    sendPieces(previewCacheBuf, previewCacheLen);
    return;
  }
  // The one SD read that had no busy gate (audit finding). Our own UI never
  // asks for it mid-print, but HTTP is now serviced from inside the print
  // loops - an SD stream from in there costs motor/button latency, and the
  // no-SD-reads-mid-print rule is only a rule if it has no exceptions.
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }

  String name = server.arg("name");
  if (!validPrintableModel(name)) {
    sendApiError(404, "model not found");
    return;
  }

  String previewType = server.arg("type");
  File f;
  // Saraso piktograma: maza (~4 KB), tad narsyklei leidziam ja laikyti - sarasas
  // atsiverciamas daznai, o piesinys keiciasi tik pergaminus.
  if (previewType == "ico") {
    File fi = SD.open(("/" + name + "/icon.png").c_str());
    if (!fi) { sendApiError(404, "icon not found"); return; }
    server.sendHeader("Cache-Control", "max-age=600");
    server.setContentLength(fi.size());
    server.send(200, "image/png", "");
    // Rankinis ciklas, o ne streamFile: pastarasis nezino apie nukeliavusi klienta, ir
    // kiekvienas gabalas degintu po sekunde `select()` laukimo. Ta pati sarga stovi
    // ir didziosios perziuros kelyje zemiau (auditas 08-30).
    {
      uint8_t buf[512];
      int n;
      WiFiClient client = server.client();
      while ((n = fi.read(buf, sizeof(buf))) > 0) {
        if (!client.connected()) break;
        client.write(buf, n);
      }
    }
    fi.close();
    return;
  }
  if (previewType == "05") f = SD.open(("/" + name + "/preview05s.png").c_str());
  else if (previewType == "1") f = SD.open(("/" + name + "/preview1s.png").c_str());
  // One consistent look (user decision): our voxel render everywhere; the
  // archive/slicer thumbnail is only the fallback when no render is cached
  // yet - it is big (slow off the SD), soft when scaled, and off-style.
  else f = openModelRender(name);      // either render, see the note above it
  if (!f && previewType.length() == 0) f = SD.open(("/" + name + "/preview.png").c_str());
  if (!f) {
    sendApiError(404, "preview not found");
    return;
  }

  server.sendHeader("Cache-Control", "max-age=86400");
  server.setContentLength(f.size());
  server.send(200, "image/png", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  // ~100 KB into a browser that walked away holds the only request thread; the
  // layer stream got this guard, this one is the same file, only bigger.
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if (!client.connected()) break;
    client.write(buf, n);
  }
  f.close();
}

// ===================================================================================
// Setup - call from setup() just BEFORE the final screen1()
// ===================================================================================

// ===================================================================================
// Firmware update over the web: GET /update (page) + POST /update (flash)
// Users download firmware.bin from GitHub Releases and upload it here.
// Runs only from loop() -> physically impossible during printing.
// ===================================================================================
bool otaWebOk = false;
bool otaBlocked = false;   // set when a flash is attempted outside the Update menu

// Security: firmware flashing is only accepted while the printer is showing
// the System -> Update screen (421) or its "Install from file" subscreen
// (422) - the latter is precisely the screen that tells the user to open the
// browser, so it must keep the gate open. Model upload from PrusaSlicer
// (/api/files/local) is intentionally NOT gated - only firmware flashing is.
static bool otaMenuOpen() { return screen == 421 || screen == 422; }

// Web flashing gate. Since 0.11.0 the browser paths (upload, Install latest,
// version picker) also work whenever the printer is idle and Web control is
// on - the strict Update-screen rule remains only for the developer espota
// path (see network_loop). Flashing while printing stays impossible.
static bool otaWebAllowed() {
  return otaMenuOpen() || (!printerBusy() && webDashboardRuntimeEnabled());
}

// Shared page chrome (head + styled card) for all firmware-update responses.
// Pass the inner card HTML; returns the full document.
String otaStyledPage(const String &inner) {
  return String(
    "<!DOCTYPE html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>TinyMaker firmware update</title>"
    // Inline data-URI favicon (project logo: layer stack + WiFi arc) -
    // shows in the browser tab and bookmarks, nothing stored on the device
    "<link rel='icon' href=\"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
    "<rect x='8' y='40' width='48' height='9' rx='3' fill='%23e8720c'/>"
    "<rect x='14' y='27' width='36' height='9' rx='3' fill='%23e8720c' opacity='.75'/>"
    "<rect x='20' y='14' width='24' height='9' rx='3' fill='%23e8720c' opacity='.5'/>"
    "<path d='M22 6 A14 14 0 0 1 42 6' fill='none' stroke='%234da3ff' stroke-width='5' stroke-linecap='round'/>"
    // Green P badge: tells the PRINTER's pinned tab apart from the landing
    // page and the manual, which share the same base logo.
    "<circle cx='47' cy='46' r='16' fill='%232fbf4f'/>"
    "<text x='47' y='53' font-family='Arial' font-size='20' font-weight='bold' fill='white' text-anchor='middle'>P</text></svg>\">"
    "<style>"
    "*{box-sizing:border-box}"
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
    "background:#1c1c1e;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#eee}"
    ".card{background:#2a2a2e;border:2px solid #e8720c;border-radius:14px;padding:28px 26px;"
    "max-width:360px;width:90%;box-shadow:0 8px 30px rgba(0,0,0,.4);text-align:center}"
    "h1{margin:0 0 4px;font-size:20px;color:#e8720c}"
    ".sub{font-size:14px;color:#eee;margin-bottom:6px}.ver{font-size:13px;color:#84bcf8;margin-bottom:20px}"
    ".hint{font-size:13px;color:#aaa;margin:16px 0}"
    "a{color:#84bcf8;text-decoration:none}a:hover{text-decoration:underline}"
    "input[type=file]{width:100%;margin:10px 0;padding:10px;border:1px solid #555;"
    "border-radius:8px;background:#1c1c1e;color:#eee;font-size:13px}"
    "input[type=submit]{width:100%;padding:12px;margin-top:8px;border:0;border-radius:8px;"
    "background:#e8720c;color:#fff;font-size:15px;font-weight:600;cursor:pointer}"
    "input[type=submit]:hover{background:#ff8419}"
    ".ok{font-size:15px;color:#5fd08a}.err{font-size:15px;color:#ff6b5f}"
    ".warn{font-size:12px;color:#e0a030;margin-top:18px}"
    // Same tab row as the dashboard - Update is the active tab here
    ".tabs{display:flex;gap:8px;margin-bottom:16px}"
    ".tabs a,.tabs span{flex:1;padding:9px 0;border-radius:8px;background:#3c3c42;color:#eee;"
    "font-size:13px;font-weight:600;text-decoration:none;text-align:center}"
    ".tabs .active{background:#e8720c;color:#fff}"
    "</style></head><body><div class='card'>"
    "<div class='tabs'><a href='/'>Dashboard</a><a href='/#settings'>Settings</a>"
    "<span class='active'>Update</span></div>") + inner + "</div></body></html>";
}

void handleUpdatePage() {
  String inner =
    "<h1>TinyMaker</h1><div class='sub'>Firmware update page</div><div class='ver'>Current version: ";
#ifdef FIRMWARE_VERSION
  inner += FIRMWARE_VERSION;
#else
  inner += "unknown";
#endif
  inner += "</div>";

  // Refuse while printing (or when Web control is off and the printer is not
  // on the Update screen).
  if (!otaWebAllowed()) {
    inner +=
      "<div class='hint'>Firmware updates are blocked while the printer is "
      "printing (or when Web control is off).</div>"
      "<div class='hint'>Wait for the print to finish, then reload this page.</div>";
    server.send(200, "text/html", otaStyledPage(inner));
    return;
  }

  inner +=
    "<div class='hint'>Get <b>firmware.bin</b> from "
    "<a href='https://github.com/slibbinas/TinyMakerWifi/releases' target='_blank' rel='noopener'>GitHub Releases</a></div>"
    "<form method='POST' action='/update' enctype='multipart/form-data'>"
    "<input type='file' name='firmware' accept='.bin' required>"
    "<input type='submit' value='Update firmware'></form>"
    "<div class='warn'>Do not power off during the update</div>";
  server.send(200, "text/html", otaStyledPage(inner));
}

// "620 / 1424 KB" i progreso ekrana. Be alokaciju: OTA metu heap'as itemptas.
static void otaProgressText(size_t done) {
  char buf[24];
  if (otaTotalBytes > 0)
    snprintf(buf, sizeof buf, "%u / %u KB", (unsigned)(done / 1024), (unsigned)(otaTotalBytes / 1024));
  else
    snprintf(buf, sizeof buf, "%u KB", (unsigned)(done / 1024));
  netProgressText(buf);
}

void handleUpdateUpload() {
  HTTPUpload &up = server.upload();
  evenLightTick();
  if (up.status == UPLOAD_FILE_START) {
    otaWebOk = false;
    otaShownBytes = 0;
    // Latch the decision once, at the start: reject a flash requested while
    // the printer is busy (see handleUpdateFinish).
    otaBlocked = !otaWebAllowed();
    if (otaBlocked) {
      DBGLN("Web OTA rejected: not in Update menu");
      return;
    }
    DBG("Web OTA start: %s\n", up.filename.c_str());
    netProgressStart("Firmware update", "Receiving...");
    // The multipart body is the .bin plus a boundary and a few headers - a couple
    // hundred bytes on ~1.4 MB. Close enough for a bar, and it is the only total
    // we get: Update.begin() is handed UPDATE_SIZE_UNKNOWN.
    otaTotalBytes = server.clientContentLength();
    otaConfirmNow();   // serving this upload proves the running image works
    if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
      DBGLN("Update.begin failed");
    }
  }
  else if (up.status == UPLOAD_FILE_WRITE) {
    if (otaBlocked) return;
    Update.write(up.buf, up.currentSize);
    if (up.totalSize - otaShownBytes >= 524288) { // redraw every 512 KB - see the upload handler note on SPI streaks
      otaShownBytes = up.totalSize;
      // "620 / 1424 KB", ne vien "620 KB": be antro skaiciaus zinai, kad kazkas vyksta,
      // bet ne ar liko sekunde, ar minute (V 08-13). Bendra dydi zinom is Content-Length;
      // jei jo nebutu (0) - grizt prie vieno skaiciaus, o ne rodyt dalyba is nulio.
      // char buferis, ne String: cia pats itempciausias heap'o momentas (Update.write
      // i flash'a), o kaimyninis netProgressCount daro lygiai taip pat (auditas 08-13).
      otaProgressText(up.totalSize);
      netProgressBar(up.totalSize, otaTotalBytes);
    }
  }
  else if (up.status == UPLOAD_FILE_END) {
    if (otaBlocked) return;
    // Paskutinis perpiesimas: su 512 KB zingsniu skaitiklis niekada nepasiekdavo
    // galo ir ekrane amzinai likdavo "1024 / 1425 KB" - atrode, kad pakibo
    // (auditas 08-13).
    otaProgressText(up.totalSize);
    netProgressBar(up.totalSize, otaTotalBytes);
    if (Update.end(true)) otaWebOk = true;
    DBG("Web OTA end: %u bytes, ok=%d\n", up.totalSize, otaWebOk);
  }
  else if (up.status == UPLOAD_FILE_ABORTED) {
    if (!otaBlocked) Update.abort();
  }
}

void handleUpdateFinish() {
  if (otaBlocked) {
    otaBlocked = false;
    server.send(403, "text/html", otaStyledPage(
      "<h1>TinyMaker</h1><div class='err'>Update blocked</div>"
      "<div class='hint'>Updates are not accepted while the printer is printing "
      "(or when Web control is off). Try again when it is idle.</div>"));
    return;
  }
  if (otaWebOk) {
    server.send(200, "text/html", otaStyledPage(
      "<h1>TinyMaker</h1><div class='ok'>Update OK</div>"
      "<div class='hint'>The printer is rebooting&hellip;</div>"));
    netMessage("Update OK", "Restarting...");
    delay(800);
    ESP.restart();
  } else {
    server.send(500, "text/html", otaStyledPage(
      "<h1>TinyMaker</h1><div class='err'>Update FAILED</div>"
      "<div class='hint'>Check the firmware.bin file and try again.</div>"));
    netMessage("Update FAILED", "");
    delay(1500);
    restoreIdleScreen();
  }
}

// ===================================================================================
// Root page: small device dashboard at http://tinymaker.local/
// ===================================================================================

String printerStateText() {
  if (sdJobKind == "delete") return "Deleting model";
  if (sdJobKind == "empty") return "Emptying trash";
  // „Unpacking", ne „Importing" (V sprendimas, SD-prog p.3): importas gali reiksti bet ka,
  // o ispakavimas pasako, kas is tikruju vyksta - ir sutampa su printerio ekranu, kuris
  // visa laika rase „Unpacking layers".
  if (sdJobKind == "import") return "Unpacking model";
  if (screen == 1111 || screen == 1112 || screen == 11111 || screen == 11112 || screen == 11113) {
    String prefix = uvLedEnabled ? "" : "Testing - ";
    switch (current_state) {
      case 0: return prefix + "Homing";
      // The UV-off wait before exposure is reported as its own state (code 9 in
      // /api/status): "Curing" with the light off would be a false statement.
      case 1: return prefix + (exposureWaiting ? "Waiting" : "Curing");   // dry run: "Testing - Curing", like the other phases (was a bare "Testing")
      case 2: return prefix + "Lifting";
      case 3: return prefix + "Dropping";
      case 4: return prefix + "Canceling";
      case 5: return prefix + "Pausing";
      case 6: return prefix + "Paused";
      case 7: return prefix + "Resuming";
      // Ne „Finished": tuo metu platforma DAR kyla, ir salia rodomas laikas iki
      // pabaigos - „baigta" su likusiu laiku yra du priestaraujantys teiginiai
      // vienoje eiluteje (V 09-04). „Lifting" netinka - taip vadinasi kiekvieno
      // sluoksnio atplesimas (case 2), ir per spaudini jis mirga simtus kartu.
      case 8: return prefix + "Raising plate";
      case 10: return prefix + "Refill resin";
      default: return uvLedEnabled ? "Printing" : "Testing";
    }
  }
  return "Idle";
}

String jsonEscape(String s) {
  s.replace("\\", "\\\\");
  s.replace("\"", "\\\"");
  s.replace("\n", "\\n");
  s.replace("\r", "\\r");
  return s;
}

String formatDuration(uint32_t secs) {
  uint32_t hours = secs / 3600UL;
  uint8_t minutes = (secs % 3600UL) / 60UL;
  uint8_t seconds = secs % 60UL;
  String out;
  if (hours > 0) {
    out += String(hours);
    out += "h ";
  }
  out += String(minutes);
  out += "m";
  if (hours == 0) {
    out += " ";
    out += String(seconds);
    out += "s";
  }
  return out;
}

uint32_t currentRunSecs() {
  if (!printerBusy() || printStartMs == 0) return 0;
  return (millis() - printStartMs) / 1000UL;
}

// Lifetime LED-on seconds, live: persisted total + the running print's session.
uint32_t currentUvLedSecs() { return totalUvLedSecs + uvLedSessionMs / 1000UL; }

uint32_t remainingPrintSecs() {
  if (!printerBusy() || layer_counter <= 0) return 0;
  long layersLeft = layer_counter - current_layer;
  if (layersLeft < 0) layersLeft = 0;

  uint32_t secs = 0;
  if (current_layer < Base_Layer) {
    secs += (Base_Layer - current_layer) * Base_Exposure;
  }
  secs += layersLeft * Regular_Exposure / 10;   // 0.17 0-3: ds -> s
  secs += layersLeft * preExposureWaitDs / 10;
  if (layersLeft > 1) {
    secs += (uint32_t)((layersLeft - 1) * motor_updown_time);
  }
  return secs;
}

bool modelPngExists(const String &name, int index) {
  String path = "/" + name + "/" + String(index) + ".png";
  File entry = SD.open(path.c_str());
  bool exists = (bool)entry;
  if (entry) entry.close();
  return exists;
}

int countModelSourceLayers(const String &name) {
  int count = 0;
  while (modelPngExists(name, count + 100)) count += 100;
  while (modelPngExists(name, count + 1)) count++;
  return count;
}

bool modelSummaryForModel(const String &name, ModelSummary &summary) {
  // Layer count from model.json when available - the directory scan below
  // costs seconds on 1000+ layer models (user finding: details sat empty).
  int sourceLayers = 0;
  if (!getModelMetadataSourceLayers(name, sourceLayers)) {
    sourceLayers = countModelSourceLayers(name);
    backfillModelMetadataLayers(name, sourceLayers);  // pay the scan once
  }
  if (!modelSummaryFromSourceLayers(sourceLayers, summary)) return false;
  double lh = 0;
  if (getModelMetadataSlicedLayerHeight(name, lh)) summary.slicedLayerHeightMm = (float)lh;
  return true;
}

bool modelStats(const String &name, int &printLayers, float &heightMm, uint32_t &timeSecs) {
  ModelSummary summary;
  if (!modelSummaryForModel(name, summary)) return false;
  printLayers = summary.printLayers;
  heightMm = summary.heightMm;
  timeSecs = summary.estimatedSecs;
  return true;
}

bool estimateModelResin(const String &name, int printLayers, double &ml) {
  if (printLayers <= 0) return false;

  double volMl = 0.0;
  countPixelsMode = true;
  estimateCancelReq = false;

  for (int layer = 1; layer <= printLayers; layer++) {
    int idx = layer;
    if (Layer_Height > 0.06) idx = layer * 2 - 1;
    String fn = "/" + name + "/" + String(idx) + ".png";
    char nc[120];
    fn.toCharArray(nc, sizeof(nc));
    whitePixelsAccum = 0;
    if (png.open((const char *)nc, myOpen, myClose, myRead, mySeek, PNGDraw) == PNG_SUCCESS) {
      png.decode(NULL, 0);
      png.close();
    }
    volMl += pxToMlRaw(whitePixelsAccum, Layer_Height);   // R-cal: shared formula (was a duplicated 0.01626)
  }

  countPixelsMode = false;
  ml = volMl;          // RAW - the caller caches this and calibrates on read
  return true;
}

uint64_t sdEntrySizeRecursive(const String &path) {
  File entry = SD.open(path.c_str());
  if (!entry) return 0;
  if (!entry.isDirectory()) {
    uint64_t size = (uint64_t)entry.size();
    entry.close();
    return size;
  }

  uint64_t total = 0;
  while (true) {
    File child = entry.openNextFile();
    if (!child) break;
    char name[101];
    child.getName(name, sizeof(name));
    bool isDir = child.isDirectory();
    uint64_t size = (uint64_t)child.size();
    child.close();
    String childPath = path + "/" + String(name);
    total += isDir ? sdEntrySizeRecursive(childPath) : size;
  }
  entry.close();
  return total;
}

void appendSummaryObjectJson(String &out, const ModelSummary &summary, uint64_t sizeBytes) {
  out += "{\"sourceLayers\":";
  out += String(summary.sourceLayers);
  out += ",\"layers\":";
  out += String(summary.sourceLayers);
  out += ",\"printLayers\":";
  out += String(summary.printLayers);
  out += ",\"heightMm\":";
  out += String(summary.heightMm, 2);
  out += ",\"estimatedSecs\":";
  out += String(summary.estimatedSecs);
  out += ",\"estimatedTime\":\"";
  out += formatDuration(summary.estimatedSecs);
  out += "\",\"sizeBytes\":\"";
  out += uint64Json(sizeBytes);
  out += "\"}";
}

void appendModelCompareJson(String &out, const char *key, const String &name) {
  out += "\"";
  out += key;
  out += "\":";
  ModelSummary summary;
  if (!modelSummaryForModel(name, summary)) {
    out += "null";
    return;
  }
  appendSummaryObjectJson(out, summary, sdEntrySizeRecursive("/" + name));
}

void appendZipCompareJson(String &out, const char *key, const char *zipPath) {
  ModelSummary summary;
  out += "\"";
  out += key;
  out += "\":";
  if (!scanZipModel(zipPath, summary)) {
    out += "null";
    return;
  }
  appendSummaryObjectJson(out, summary, summary.sizeBytes);
}

long formLong(const char *name, long fallback, long minVal, long maxVal) {
  if (!server.hasArg(name)) return fallback;
  long v = server.arg(name).toInt();
  if (v < minVal) return minVal;
  if (v > maxVal) return maxVal;
  return v;
}

// Wait before exposure: the form sends SECONDS (step 0.5), stored in deciseconds,
// 0-10 s. A missing or unparsable field keeps the fallback.
uint8_t preExposureWaitFromForm(uint8_t fallback) {
  if (!server.hasArg("pre_exposure_wait")) return fallback;
  String a = server.arg("pre_exposure_wait");
  a.trim();
  if (a.length() == 0) return fallback;
  long ds = lroundf(a.toFloat() * 10.0f);
  return (uint8_t)constrain(ds, 0L, 100L);
}

String formString(const char *name, const String &fallback, uint16_t maxLen) {
  if (!server.hasArg(name)) return fallback;
  String v = server.arg(name);
  v.trim();
  if (v.length() > maxLen) v = v.substring(0, maxLen);
  return v;
}

void sendApiError(int code, const char *message) {
  String out = "{\"ok\":false,\"error\":\"";
  out += jsonEscape(message);
  out += "\"}";
  server.send(code, "application/json", out);
}

void sendApiOk(const String &extra) {
  String out = "{\"ok\":true";
  out.reserve(extra.length() + 24);   // the body is copied here in full
  if (extra.length() > 0) {
    out += ",";
    out += extra;
  }
  out += "}";
  server.send(200, "application/json", out);
}

bool safeRootName(const String &name) {
  if (name.length() == 0 || name.length() > 100) return false;
  if (name == "." || name == "..") return false;
  return name.indexOf('/') < 0 && name.indexOf('\\') < 0;
}

bool rootEntryManaged(const String &name, bool isDir) {
  if (!safeRootName(name)) return false;
  if (name.startsWith(".tm_")) return false;
  if (isDir) {
    File probe = SD.open(("/" + name + "/1.png").c_str());
    if (!probe) return false;
    probe.close();
    return true;
  }
  String lower = name;
  lower.toLowerCase();
  return lower.endsWith(".sl1") || lower.endsWith(".zip");
}

// ---- SD-trash: delete = move to a trash entry in the root ------------------------
// Deleting a model used to remove its hundreds of layer files one by one - long
// enough to need a progress bar. Now it is one rename into "/.tm_trash_<k>_<name>"
// (instant), which also makes it undoable. The list already ignores everything
// that starts with ".tm_", so the trash needs no folder of its own. <k> (1..99)
// keeps two deletes of the same name apart. Emptying the trash is the real,
// long delete - an SD job (sdJobRun), started from the dashboard.
#define SD_TRASH_PREFIX ".tm_trash_"

bool sdTrashEntryName(const String &name) {
  return name.startsWith(SD_TRASH_PREFIX) && name.length() <= 120 &&
         name.indexOf('/') < 0 && name.indexOf('\\') < 0;
}

// "" when the entry name carries no original name.
String sdTrashOriginal(const String &entry) {
  int us = entry.indexOf('_', strlen(SD_TRASH_PREFIX));
  return us < 0 ? String("") : entry.substring(us + 1);
}

// Rename within the root. SdFat makes the new entry first and, for a folder, then
// asks for a free cluster; when that fails it leaves the new entry behind as an
// empty file - a trash item that "restores" to nothing, or a file that blocks the
// name for good. That leftover is removed here. `full` = the card has no free
// cluster and nothing else went wrong: the only failure after which deleting for
// good is safe. After a later one (a card error) both names may point at the same
// data, so the caller must not touch either.
bool sdRootRename(const String &from, const String &to, bool &full) {
  full = false;
  if (SD.rename(("/" + from).c_str(), ("/" + to).c_str())) return true;
  File left = SD.open(("/" + to).c_str());
  if (left) {
    bool leftover = !left.isDirectory() && left.size() == 0;
    left.close();
    if (!leftover || !SD.remove(("/" + to).c_str())) return false;
  }
  uint64_t total = 0, freeB = 0;
  full = sdCardUsage(total, freeB) && freeB == 0;
  return false;
}

bool sdMoveToTrash(const String &name, bool &full) {
  full = false;
  for (int k = 1; k < 100; k++) {
    String target = String(SD_TRASH_PREFIX) + String(k) + "_" + name;
    if (SD.exists(("/" + target).c_str())) continue;
    return sdRootRename(name, target, full);
  }
  return false;   // 99 copies of one name: empty the trash first
}

// ---- SD-hidden: why a root entry is not in the model list -------------------------
// Things the printer itself keeps in the root. Never offered for deletion.
bool printerOwnedRootEntry(const String &name) {
  if (name.startsWith(".tm_")) return true;
  static const char *const owned[] = {
    "resin", "lib", "tmlab", "bootanim", "links.json", "tinymaker-resume.txt", "tinymaker-backup.json"
  };
  for (const char *o : owned) if (name.equalsIgnoreCase(o)) return true;
  return false;
}

// "" = listed as a model/archive. "trash" has its own list and is not "hidden".
// "no-layer1" and "not-model" are foreign - the dashboard may move them to the trash.
const char *rootEntryHiddenReason(const String &name, bool isDir) {
  if (sdTrashEntryName(name)) return "trash";
  if (rootEntryManaged(name, isDir)) return "";
  if (printerOwnedRootEntry(name)) return "printer";
  // Windows/macOS keep these on any card they touch and recreate them - not offered.
  if (name.equalsIgnoreCase("System Volume Information") || name.startsWith(".")) return "system";
  if (!safeRootName(name)) return "bad-name";   // cannot be addressed by the API
  return isDir ? "no-layer1" : "not-model";
}

bool hiddenReasonDeletable(const char *why) {
  return !strcmp(why, "no-layer1") || !strcmp(why, "not-model");
}

bool validPrintableModel(const String &name) {
  if (!safeRootName(name)) return false;
  File entry = SD.open(("/" + name).c_str());
  if (!entry) return false;
  bool isDir = entry.isDirectory();
  entry.close();
  return isDir && rootEntryManaged(name, true);
}

void handleApiFiles() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }

  File dir = SD.open("/");
  if (!dir) {
    sendApiError(503, "sd card unavailable");
    return;
  }

  uint64_t totalBytes = 0;
  uint64_t freeBytes = 0;
  bool usageOk = sdCardUsage(totalBytes, freeBytes);
  uint64_t usedBytes = (usageOk && totalBytes >= freeBytes) ? (totalBytes - freeBytes) : 0;
  int usagePct = (usageOk && totalBytes > 0) ? (int)((usedBytes * 100ULL) / totalBytes) : 0;

  String out = "{\"ok\":true,\"sdReady\":true";
  // One upfront allocation instead of a realloc per append: right after a big
  // upload+unpack the heap is fragmented, and a failed String append is SILENT
  // - the list went out truncated and the dashboard's SD manager "disappeared"
  // (external beta report, feedback #4).
  // 0.17 EST-model added ~20 B per row on top of the ~190 B it already used,
  // and 64 rows have to fit with room to spare - see the silent-append note.
  out.reserve(15360);
  out += ",\"usageKnown\":";
  out += usageOk ? "true" : "false";
  out += ",\"totalBytes\":\"";
  out += uint64Json(totalBytes);
  out += "\",\"freeBytes\":\"";
  out += uint64Json(freeBytes);
  out += "\",\"usedBytes\":\"";
  out += uint64Json(usedBytes);
  out += "\",\"usagePct\":";
  out += String(usagePct);
  out += ",\"items\":[";
  bool first = true;
  int shown = 0;
  int skipped = 0;
  // SD-hidden / SD-trash: what is left out, and why, goes out in two short side
  // lists. They are diagnostics, not a second model list - capped, and given their
  // own small buffers so they can never push the model rows over the reservation.
  String hiddenOut, trashOut;
  hiddenOut.reserve(1600);
  trashOut.reserve(2400);
  int hiddenListed = 0, trashCount = 0, trashListed = 0;
  uint64_t trashBytes = 0;
  while (true) {
    File entry = dir.openNextFile();
    if (!entry) break;

    // Trash entries are up to 120 chars (prefix + a 100-char name); a shorter
    // buffer would cut the name a restore needs.
    char rawName[128];
    entry.getName(rawName, sizeof(rawName));
    String name = String(rawName);
    bool isDir = entry.isDirectory();
    uint64_t bytes = isDir ? 0 : (uint64_t)entry.size();
    entry.close();

    const char *why = rootEntryHiddenReason(name, isDir);
    if (!strcmp(why, "trash")) {
      trashCount++;
      String orig = sdTrashOriginal(name);
      if (isDir && trashListed < 8) {
        // Folder size rides on model.json, as in the model rows; foreign folders
        // have none and count as 0. Read only for the listed entries - a 4 KB read
        // per trash folder, with the 15 KB list held, is not worth an exact total:
        // past 8 the total is a lower bound.
        String meta;
        double fb = 0;
        if (readModelMetadataJson(name, meta) && readJsonNumberField(meta, "folder_bytes", fb))
          bytes = (uint64_t)fb;
      }
      trashBytes += bytes;
      if (trashListed < 8 && orig.length() > 0) {
        if (trashListed) trashOut += ",";
        trashOut += "{\"id\":\"";
        trashOut += jsonEscape(name);
        trashOut += "\",\"name\":\"";
        trashOut += jsonEscape(orig);
        trashOut += "\",\"dir\":";
        trashOut += isDir ? "true" : "false";
        trashOut += ",\"bytes\":\"";
        trashOut += uint64Json(bytes);
        trashOut += "\"}";
        trashListed++;
      }
      continue;
    }
    // Long model names (up to 100 chars) make a row far bigger than the
    // ~210 B average, so cap on the buffer too - a String that outgrows
    // its reservation fails its append SILENTLY on a fragmented heap.
    if (why[0] == 0 && (shown >= 64 || out.length() > 14000)) why = "list-full";
    if (why[0] != 0) {
      skipped++;
      if (hiddenListed < 8) {
        if (hiddenListed) hiddenOut += ",";
        hiddenOut += "{\"name\":\"";
        hiddenOut += jsonEscape(name);
        hiddenOut += "\",\"dir\":";
        hiddenOut += isDir ? "true" : "false";
        hiddenOut += ",\"reason\":\"";
        hiddenOut += why;
        hiddenOut += "\"}";
        hiddenListed++;
      }
      continue;
    }

    if (!first) out += ",";
    first = false;
    out += "{\"name\":\"";
    out += jsonEscape(name);
    out += "\",\"type\":\"";
    out += isDir ? "model" : "archive";
    out += "\",\"printable\":";
    out += isDir ? "true" : "false";
    // Folder sizes are NOT computed here anymore: sdFolderSize walked every
    // layer file of every model, making the list O(models x layers) slow.
    // Archives keep their (cheap) file size; model folders report 0.
    out += ",\"sizeBytes\":";
    out += "\"";
    out += uint64Json(bytes);
    out += "\"";
    if (isDir) {
      // ONE model.json read per row, reused for both fields. Two helpers would
      // mean two SD opens per model, and this loop already runs 64 times.
      String meta;
      if (readModelMetadataJson(name, meta)) {
        String publicId;
        if (readJsonStringField(meta, "connect_public_id", publicId)) {
          out += ",\"connectPublicId\":\"";
          out += jsonEscape(publicId);
          out += "\"";
        }
        // 0.17 EST-model: the time each model needs WITH the resin in force.
        // Recomputed on the way out (like R-cal does with ml) rather than read
        // from the file, so switching profile refreshes every row at once. A
        // model without metadata simply has no time - re-scanning its layers
        // here is the O(models x layers) walk that was deliberately removed.
        // Rides along on the model.json read the row already does, so the file
        // list gets folder sizes back without the O(models x layers) walk that
        // made it slow enough to remove in the first place.
        double fb = 0;
        if (readJsonNumberField(meta, "folder_bytes", fb)) {
          out += ",\"folderBytes\":\"";
          out += uint64Json((uint64_t)fb);
          out += "\"";
        }
        double layers = 0;
        ModelSummary est;
        if (readJsonNumberField(meta, "source_layers", layers) &&
            modelSummaryFromSourceLayers((int)layers, est)) {
          out += ",\"estimatedSecs\":";
          out += String(est.estimatedSecs);
        }
        // Arrival order, so the dashboard can show the newest model first. Rides
        // along on the same read; missing on anything imported before 0.17, which
        // is exactly right - those ARE the older models.
        double seq = 0;
        if (readJsonNumberField(meta, "import_seq", seq) && seq > 0) {
          out += ",\"importSeq\":";
          out += String((uint32_t)seq);
        }
      }
    }
    out += "}";
    shown++;
  }
  dir.close();

  out += "],\"hiddenCount\":";
  out += String(skipped);
  out += ",\"hidden\":[";
  // Sent in chunks: appending the side lists to `out` would outgrow its 15 KB
  // reservation, and a failed append is silent (see the reserve above).
  server.setContentLength(CONTENT_LENGTH_UNKNOWN);
  server.send(200, "application/json", "");
  server.sendContent(out);
  out = String();   // free the big buffer before the tail is built
  // An EMPTY chunk is the end-of-body marker in WebServer (core 2.0.14): sending
  // an empty list would cut the JSON right there (auditor find, 12-10).
  if (hiddenOut.length()) server.sendContent(hiddenOut);
  String mid = "],\"trashCount\":";
  mid += String(trashCount);
  mid += ",\"trashBytes\":\"";
  mid += uint64Json(trashBytes);
  mid += "\",\"trash\":[";
  server.sendContent(mid);
  if (trashOut.length()) server.sendContent(trashOut);
  server.sendContent("]}");
  server.sendContent("");   // end of the chunked body
}

void handleApiFileModel() {
  // Plain details are read-only, but the ?estimate scan occupies the printer
  // for minutes (decodes every layer) - that is an action, so gate it.
  if (server.hasArg("estimate") && rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }

  String name = server.arg("name");
  if (!validPrintableModel(name)) {
    sendApiError(404, "model not found");
    return;
  }

  ModelSummary summary;
  if (!modelSummaryForModel(name, summary)) {
    sendApiError(400, "model is not printable");
    return;
  }

  String out = "{\"ok\":true,\"name\":\"";
  out += jsonEscape(name);
  out += "\",\"sourceLayers\":";
  out += String(summary.sourceLayers);
  out += ",\"layers\":";
  out += String(summary.sourceLayers);
  out += ",\"printLayers\":";
  out += String(summary.printLayers);
  out += ",\"heightMm\":";
  out += String(summary.heightMm, 2);
  out += ",\"estimatedSecs\":";
  out += String(summary.estimatedSecs);
  out += ",\"estimatedTime\":\"";
  out += formatDuration(summary.estimatedSecs);
  out += "\",\"slicedLayerHeightMm\":";
  out += String(summary.slicedLayerHeightMm, 3);
  out += ",\"flatWarning\":";
  out += slicedIsFlat(summary.slicedLayerHeightMm) ? "true" : "false";
  out += ",\"preview\":";
  bool preview05 = sdPathExists("/" + name + "/preview05s.png");
  bool preview1 = sdPathExists("/" + name + "/preview1s.png");
  bool previewLegacy = sdPathExists("/" + name + "/preview.png");
  // Either render counts (see openModelRender): the picture is the same model
  // at any layer height, so a resin switch must not make it "missing".
  bool previewExists = preview1 || preview05 || previewLegacy;
  out += previewExists ? "true" : "false";
  out += ",\"preview05\":";
  out += preview05 ? "true" : "false";
  out += ",\"preview1\":";
  out += preview1 ? "true" : "false";

  String connectPublicId;
  if (getModelMetadataConnectPublicId(name, connectPublicId)) {
    out += ",\"connectPublicId\":\"";
    out += jsonEscape(connectPublicId);
    out += "\"";
  }

  // Opening a model is the one moment we are already busy with just this one,
  // so fill in the folder size for anything imported before 0.17 recorded it.
  // After this the file list shows it like any other model.
  {
    String meta;
    double have = 0;
    if (readModelMetadataJson(name, meta) &&
        !readJsonNumberField(meta, "folder_bytes", have)) {
      uint32_t fb = sdFolderBytes(name);
      if (fb > 0) setModelMetadataFolderBytes(name, fb);
    }
  }

  double ml = 0;
  bool resinKnown = getModelMetadataResin(name, ml);
  bool resinOk = resinKnown;
  if (!resinKnown && server.hasArg("estimate")) {
    resinOk = estimateModelResin(name, summary.printLayers, ml);
    if (resinOk) setModelMetadataResin(name, ml);
  }
  out += ",\"resinEstimated\":";
  out += resinOk ? "true" : "false";
  if (resinOk) {
    // R-cal: `ml` (fresh or from model.json) is the RAW geometric estimate -
    // calibrate on the way out, so re-calibrating refreshes cached models too.
    out += ",\"resinMl\":";
    out += String(ml * resinCalFactor + resinFixedMl, 1);
  }

  out += "}";
  server.send(200, "application/json", out);
}

void handleApiFileModelMetadata() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }

  String name = formString("name", "", 100);
  if (!validPrintableModel(name)) {
    sendApiError(404, "model not found");
    return;
  }

  ModelImportOptions options;
  options.connectPublicId = formString("connect_public_id", "", 32);
  options.connectUrl = formString("connect_url", "", 160);
  options.originalCredits = formString("original_credits", "", 160);
  options.licenseName = formString("license", "", 32);
  if (server.hasArg("resin_ml")) {
    options.resinKnown = true;
    options.resinMl = server.arg("resin_ml").toDouble();
  }
  String sharedModelName = formString("shared_model_name", "", 120);

  if (!updateModelMetadataConnectShare(name, options, sharedModelName)) {
    sendApiError(500, "metadata update failed");
    return;
  }
  sendApiOk("\"metadata\":true");
}

bool deleteSdItem(const String &requestedName, String &error) {
  if (printerBusy()) {
    error = "printer busy";
    return false;
  }

  if (!sdCardReady()) {
    error = "sd card unavailable";
    return false;
  }

  String name = requestedName;
  if (!safeRootName(name)) {
    error = "invalid sd item";
    return false;
  }

  String path = "/" + name;
  File entry = SD.open(path.c_str());
  if (!entry) {
    error = "sd item not found";
    return false;
  }
  bool isDir = entry.isDirectory();
  // SdFat also opens a file by its 8.3 short name (TINYMA~1.TXT), which would slip
  // a printer file past the name checks below - they must see the real name.
  char realName[128];
  bool named = entry.getName(realName, sizeof(realName));
  entry.close();
  if (!named || !name.equalsIgnoreCase(realName)) {
    error = "sd item not found";
    return false;
  }

  // Models and archives, plus foreign entries from the "hidden" list (SD-hidden /
  // #105). The printer's own files are never offered.
  const char *why = rootEntryHiddenReason(name, isDir);
  if (why[0] != 0 && !hiddenReasonDeletable(why)) {
    error = "unsupported sd item";
    return false;
  }

  // SD-trash: one rename, so it no longer needs a deferred job - the real
  // delete happens when the trash is emptied.
  bool full = false;
  if (sdMoveToTrash(name, full)) {
    // The printer may be standing on this model's screens with Start under OK, and
    // Start does not look at the card again: it would "print" missing layers, a
    // full run of black masks. The old delete job ended on the idle screen too.
    if (screen == 11 || screen == 111 || (screen >= 113 && screen <= 116)) {
      startFromResin = false; webStartPrint = false;
      resinWarnAccepted = false; refillAsked = false;
      restoreIdleScreen();
    }
    return true;
  }
  if (!full) {
    error = "delete failed";
    return false;
  }
  // No room for the rename - exactly when people delete to make room. Then delete
  // for good, as before the trash: a file at once, a folder as the deferred job
  // (it takes tens of seconds; see sdJobRun).
  if (!isDir) {
    if (SD.remove(path.c_str())) { error = "no-trash"; return true; }   // see the handler
    error = "delete failed";
    return false;
  }
  sdJobName = name;
  sdJobKind = "delete";   // set last - this flips printerBusy() on
  return true;
}

// POST /api/trash/restore?id=<trash entry> - puts a deleted item back under its
// own name. Refused when that name is taken again (a new upload of the same model).
void handleApiTrashRestore() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfResumePending()) return;   // the SD stays as the resume prompt left it
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }
  String id = server.arg("id");
  String orig = sdTrashOriginal(id);
  if (!sdTrashEntryName(id) || !safeRootName(orig) || !SD.exists(("/" + id).c_str())) {
    sendApiError(404, "not in the trash");
    return;
  }
  if (SD.exists(("/" + orig).c_str())) {
    sendApiError(409, "an item with this name is on the card");
    return;
  }
  bool full = false;
  if (!sdRootRename(id, orig, full)) {
    sendApiError(500, full ? "the card is full - free some space first" : "restore failed");
    return;
  }
  sdRev++;
  sendApiOk("\"restored\":true");
}

// The skip-th trash entry in the root (false = no more). Skip lets the empty job
// step over an entry it could not delete instead of retrying it forever.
bool sdTrashNth(int skip, String &name, bool &isDir) {
  File dir = SD.open("/");
  if (!dir) return false;
  bool found = false;
  while (!found) {
    File entry = dir.openNextFile();
    if (!entry) break;
    char n[128];
    entry.getName(n, sizeof(n));
    isDir = entry.isDirectory();
    entry.close();
    name = String(n);
    if (sdTrashEntryName(name) && skip-- == 0) found = true;
  }
  dir.close();
  return found;
}

// POST /api/trash/empty - the real, long delete. Queued for the idle loop like
// the old folder delete (sdJobRun), so this handler answers at once and every
// dashboard follows the job through the /api/status sdJob fields.
void handleApiTrashEmpty() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfResumePending()) return;   // its progress screen would cover the prompt
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }
  String first;
  bool firstIsDir = false;
  if (!sdTrashNth(0, first, firstIsDir)) {
    sendApiOk("\"queued\":false");
    return;
  }
  sdJobName = "trash";
  sdJobKind = "empty";   // set last - this flips printerBusy() on
  sendApiOk("\"queued\":true");
}

// GET /api/files/layer?name=X&i=N - one sliced-layer PNG straight from SD.
// Feeds the dashboard's 3D preview (the browser renders; the ESP32 only
// streams files). With source=1 (what the dashboard always sends - the picture
// must not change with the resin) i IS the file number. Without it, i is a
// PRINT layer index, mapped the same way print_next_png() does: at 0.10 mm the
// printer pairs two 0.05 mm slices, so it reads every other file.
// Read-only, so allowed with Web control off; blocked while printing (SD busy).
void handleApiFileLayer() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(503, "sd card unavailable");
    return;
  }
  String name = server.arg("name");
  if (!validPrintableModel(name)) {
    sendApiError(404, "model not found");
    return;
  }
  long i = server.arg("i").toInt();
  if (i < 1 || i > 20000) {
    sendApiError(400, "bad layer index");
    return;
  }
  bool rawSource = server.hasArg("source") && server.arg("source") == "1";
  float layerHeight = server.hasArg("layer_height") ? server.arg("layer_height").toFloat() : Layer_Height;
  long fileIdx = rawSource ? i : ((layerHeight > 0.06) ? (2 * i - 1) : i);
  String path = "/" + name + "/" + String(fileIdx) + ".png";
  File f = SD.open(path.c_str());
  if (!f) {
    sendApiError(404, "layer not found");
    return;
  }
  server.sendHeader("Cache-Control", "max-age=86400"); // layers never change
  server.setContentLength(f.size());
  server.send(200, "image/png", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  // Stop the moment the browser walks away (its layer fetch times out after
  // 20 s and drops the image). Writing on into a dead socket held the single
  // request thread and made the NEXT layer late too - which is how one stalled
  // layer turned into a stalled preview (V: frozen at 221/240, 08-16).
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if (!client.connected()) break;
    client.write(buf, n);
  }
  f.close();
}

void handleApiFileDelete() {
  if (rejectIfWebControlOff()) return;
  // Nebaigtas spaudinys laukia atsakymo, o jo irasas rodo i modeli korteleje -
  // istrynus ji tesimas nebeturetu is ko vykti (auditas 08-16).
  if (rejectIfResumePending()) return;
  String error;
  if (!deleteSdItem(server.arg("name"), error)) {
    int code = 400;
    if (error == "printer busy") code = 409;
    if (error == "sd card unavailable") code = 503;
    if (error == "sd item not found") code = 404;
    if (error == "delete failed") code = 500;
    sendApiError(code, error.c_str());
    return;
  }

  if (sdJobKind == "delete") {
    // Full card: no trash, a permanent delete queued for the idle loop.
    sendApiOk("\"queued\":true,\"trash\":false");
    return;
  }
  sdRev++;  // 0-28: every dashboard refreshes its list
  // A file deleted for good (full card) must not be announced as restorable.
  sendApiOk(error == "no-trash" ? "\"deleted\":true,\"trash\":false" : "\"deleted\":true,\"trash\":true");
}

bool queueModelPrint(const String &requestedName, String &error) {
  if (printerBusy()) {
    error = "printer busy";
    return false;
  }
  if (!sdCardReady()) {
    error = "sd card unavailable";
    return false;
  }

  String name = requestedName;
  if (!safeRootName(name)) {
    error = "invalid model";
    return false;
  }

  String path = "/" + name;
  File entry = SD.open(path.c_str());
  if (!entry) {
    error = "model not found";
    return false;
  }
  bool isDir = entry.isDirectory();
  entry.close();

  if (!isDir || !rootEntryManaged(name, true)) {
    error = "only printable model folders can be started";
    return false;
  }

  name.toCharArray(foldersel_long, sizeof(foldersel_long));
  foldersel = name;
  selIsArchive = false;
  root = SD.open("/");

  printBlockMsg = "";
  if (!prepareSelectedPrintPreview()) {
    delay(1000);
    restoreIdleScreen();
    error = printBlockMsg.length() ? printBlockMsg : "model is not printable";
    return false;
  }

  webStartPrint = true;
  return true;
}

String configJson() {
  bool mqttConfigured = mqttEnabled || mqttHost.length() > 0 || mqttUser.length() > 0 ||
                        mqttPass.length() > 0 || mqttPort != 1883 || mqttTopic != "TinyMaker";
  String out = "\"locked\":";
  out.reserve(2560);   // ~98 appends incl. four sub-JSONs; a failed one is silent
  out += printerBusy() ? "true" : "false";
  out += ",\"layerHeight\":";
  out += String(Layer_Height, 2);
  out += ",\"baseExposure\":";
  out += String(Base_Exposure);
  out += ",\"regularExposure\":";
  out += String(Regular_Exposure / 10.0, 1);      // 0.17 0-3: seconds (deciseconds/10)
  out += ",\"prevRegularExposure\":";
  out += String(prevRegularExposure / 10.0, 1);   // seconds (0.0 = no undo available)
  out += ",\"prevBaseExposure\":";
  out += String(prevBaseExposure);                // seconds (0 = no undo available)
  out += ",\"baseLayers\":";
  out += String(Base_Layer);
  out += ",\"transitionLayers\":";
  out += String(Transition_Layer);
  out += ",\"slowLiftDistance\":";
  out += String(Slow_Lift_Distance);
  out += ",\"fastLiftDistance\":";
  out += String(Fast_Lift_Distance);
  out += ",\"slowLiftFeedrate\":";
  out += String(Slow_Lift_Feedrate);
  out += ",\"fastLiftFeedrate\":";
  out += String(Fast_Lift_Feedrate);
  out += ",\"dropBackFeedrate\":";
  out += String(Drop_Back_Feedrate);
  out += ",\"greyThreshold\":";
  out += String(greyThreshold);
  out += ",\"preExposureWait\":";
  out += String(preExposureWaitDs / 10.0, 1);   // seconds
  out += ",\"vatMl\":";
  out += String(Vat_Capacity_Ml);
  out += ",\"lowResinPause\":";
  out += lowResinPauseEnabled ? "true" : "false";
  out += ",\"lowResinMl\":";
  out += String(lowResinThresholdMl);
  out += ",\"lowResinWarnMl\":";
  out += String(lowResinWarnMl);
  out += ",\"resinCalFactor\":";            // R-cal 0.17: slope
  out += String(resinCalFactor, 3);
  out += ",\"resinFixedMl\":";              // per-print plate film (ml)
  out += String(resinFixedMl, 2);
  out += ",\"resinDensity\":";
  out += String(resinDensity, 3);
  out += ",\"slicerOn\":";                  // 0.17 SL-mod: module live?
  out += slicerModuleOn ? "true" : "false";
  out += ",\"resinProfile\":\"";            // 0.17 0-16: the profile in force
  out += jsonEscape(resinProfileName);
  out += "\",\"vatEmptyG\":";               // moulded constant unless someone re-weighed it
  out += String(vatEmptyG, 2);
  out += ",\"lastPrintRawMl\":";            // -1 = nothing to calibrate against yet
  out += String(lastPrintRawMl, 2);
  {
    // Mirror of the fit gate in resinFitCalibration(): the UI must not say
    // "calibrated" when two samples exist but sit too close for a real fit.
    float lo = calRawA < calRawB ? calRawA : calRawB;
    float hi = calRawA < calRawB ? calRawB : calRawA;
    bool two = calRawA > 0 && calMeasA > 0 && calRawB > 0 && calMeasB > 0 &&
               (hi - lo) >= 0.5f && (hi - lo) >= 0.25f * hi;
    out += ",\"calTwoPoint\":";
    out += two ? "true" : "false";
  }
  out += ",\"calSamples\":[";               // [{raw,measured}, ...] 0..2 entries
  if (calRawA > 0) { out += "{\"slot\":1,\"raw\":" + String(calRawA, 2) + ",\"grams\":" + String(calMeasA, 2) +
                            ",\"ml\":" + String(calMeasA / resinDensity, 2) + "}"; }
  if (calRawB > 0) { if (calRawA > 0) out += ","; out += "{\"slot\":2,\"raw\":" + String(calRawB, 2) + ",\"grams\":" + String(calMeasB, 2) +
                            ",\"ml\":" + String(calMeasB / resinDensity, 2) + "}"; }
  out += "]";
  out += ",\"askRefill\":";
  out += askRefillEnabled ? "true" : "false";
  out += ",\"evenLight\":";
  out += evenLightEnabled ? "true" : "false";
  out += ",\"evenLightCalibrated\":";
  out += evenHistN ? "true" : "false";
  out += ",\"evenLightDate\":\"";
  out += evenHistN ? evenHist[evenUse].date : "";
  out += "\",\"previewFlip\":";
  out += previewFlip ? "true" : "false";
  out += ",\"uiTimeoutSecs\":";
  out += String(uiTimeoutSecs);
  out += ",\"dryRun\":";
  out += uvLedEnabled ? "false" : "true";
  out += ",\"uvLedEnabled\":";
  out += uvLedEnabled ? "true" : "false";
  out += ",\"wifiEnabled\":";
  out += wifiEnabled ? "true" : "false";
  out += ",\"webDashboardEnabled\":";
  out += webDashboardEnabled ? "true" : "false";
  out += ",\"bootUpdateCheck\":";
  out += bootUpdateCheckEnabled ? "true" : "false";
  out += ",\"resumeEnabled\":";
  out += resumeEnabled ? "true" : "false";
  out += ",\"resumePrecise\":";
  out += resumePrecise ? "true" : "false";
  out += ",\"pauseLiftMm\":";
  out += String(pauseLiftMm);
  out += ",\"statsPing\":";
  out += statsPingEnabled ? "true" : "false";
  out += ",\"mqttEnabled\":";
  out += mqttEnabled ? "true" : "false";
  out += ",\"mqttConfigured\":";
  out += mqttConfigured ? "true" : "false";
  out += ",\"mqttHost\":\"";
  out += jsonEscape(mqttHost);
  out += "\",\"mqttPort\":";
  out += String(mqttPort);
  out += ",\"mqttUser\":\"";
  out += jsonEscape(mqttUser);
  out += "\",\"mqttPasswordSet\":";
  out += mqttPass.length() > 0 ? "true" : "false";
  out += ",\"mqttTopic\":\"";
  out += jsonEscape(mqttTopic);
  out += "\"";
  // Cached: the dashboard polls /api/config and the three SD opens per
  // request (ready + exists + epoch) added up. Refreshed lazily once and
  // after every Backup-to-SD write.
  if (!sdBackupCacheValid && !printerBusy()) refreshSdBackupCache();
  bool sdBk = !printerBusy() && sdBackupCachePresent;
  out += ",\"sdBackupPresent\":";
  out += sdBk ? "true" : "false";
  out += ",\"sdBackupEpoch\":";
  out += String(sdBk ? sdBackupCacheEpoch : 0);
  out += tinymakerConnectConfigJson();
  out += ",\"gatewayEnabled\":";
  out += gatewayEnabled ? "true" : "false";
  out += ",\"gatewayBaseUrl\":\"";
  out += jsonEscape(gatewayBaseUrl);
  // The key itself never leaves NVS - the dashboard only needs to know whether
  // one is stored, the same hint the Connect token gets.
  out += "\",\"gatewayKeySet\":";
  out += gatewayDeviceKey.length() > 0 ? "true" : "false";
  out += ",\"gatewayLastStatus\":\"";
  out += jsonEscape(gatewayLastStatus);
  out += "\"";
  out += tinymakerTelegramConfigJson();
  out += tinymakerWhatsAppConfigJson();
  out += tinymakerDiscordConfigJson();
  return out;
}

// HTML varnele, kai ji nuimta, formoje NESIUNCIAMA, tad sis endpoint'as skaite
// „nera = isjungta". Pultui tai teisinga (jis siuncia visa forma), bet bet kokia
// daline uzklausa isjungdavo visus 13 jungikliu iskart, tarp ju WiFi - printeris
// dingdavo is tinklo. Taip nutiko du kartus (08-11, 08-12).
//
// Pultas savo forma pazymi `form_full`. Be sios zymos varneles, kuriu uzklausoje
// nera, paliekamos kaip buvo: daline uzklausa gali ijungti, bet ne isjungti.
static bool formFullPost = false;
static inline bool formCheck(const char *name, bool cur) {
  if (server.hasArg(name)) return true;
  return formFullPost ? false : cur;
}

void applyConfigRequest() {
  float requestedLayer = server.hasArg("layer_height") ? server.arg("layer_height").toFloat() : Layer_Height;
  Layer_Height = requestedLayer < 0.075 ? 0.05 : 0.10;
  // Pilna forma pripazistama tik jei kartu atkeliauja ir sunkieji laukai, kuriuos
  // pultas siuncia VISADA. Vien zymos neuztenka: 08-12 pats testui nusiunciau
  // "base_exposure=9&form_full=1" ir tuo isjungiau visus jungiklius - zyma buvo
  // teisinga, o forma - ne. Dabar toks siuntinys skaitomas kaip dalinis.
  formFullPost = server.hasArg("form_full") &&
                 server.hasArg("vat_ml") &&
                 server.hasArg("pause_lift") &&
                 server.hasArg("ui_timeout");
  // What is not sent stays as it is.
  long oldBase = Base_Exposure;
  Base_Exposure = formLong("base_exposure", Base_Exposure, 5, 60);   // 0.17 0-3: base min 5 s
  rememberPrevBaseExposure(oldBase);   // no-op unless it actually changed
  long oldRegular = Regular_Exposure;
  {
    // 0.17 0-3: the form sends Regular in SECONDS (step 0.1); store deciseconds.
    float regSecs = server.hasArg("regular_exposure")
                      ? server.arg("regular_exposure").toFloat()
                      : (Regular_Exposure / 10.0f);
    long regDs = lroundf(regSecs * 10.0f);
    if (regDs < 10) regDs = 10; else if (regDs > 300) regDs = 300;
    Regular_Exposure = regDs;
  }
  rememberPrevRegularExposure(oldRegular);   // no-op unless it actually changed
  Base_Layer = formLong("base_layer", Base_Layer, 1, 8);
  Transition_Layer = formLong("transition_layer", Transition_Layer, 0, 10);
  Slow_Lift_Distance = formLong("slow_lift_distance", Slow_Lift_Distance, 1, 3);
  Fast_Lift_Distance = formLong("fast_lift_distance", Fast_Lift_Distance, 1, 3);
  Slow_Lift_Feedrate = formLong("slow_lift_feedrate", Slow_Lift_Feedrate, 20, 50);
  Fast_Lift_Feedrate = formLong("fast_lift_feedrate", Fast_Lift_Feedrate, 20, 50);
  Drop_Back_Feedrate = formLong("drop_back_feedrate", Drop_Back_Feedrate, 20, 50);
  greyThreshold = formLong("grey_threshold", greyThreshold, 0, 255);
  preExposureWaitDs = preExposureWaitFromForm(preExposureWaitDs);
  Vat_Capacity_Ml = formLong("vat_ml", Vat_Capacity_Ml, 10, 40);
  lowResinPauseEnabled = formCheck("low_resin_pause", lowResinPauseEnabled);
  lowResinThresholdMl = formLong("low_resin_ml", lowResinThresholdMl, 3, 8);
  lowResinWarnMl = formLong("low_resin_warn", lowResinWarnMl, 5, 8);    // 0.17 #40: WARN level
  // R-cal: density is a measured property (weigh a known syringe volume), so it
  // is a plain setting - not part of the print-weighing calibration.
  if (server.hasArg("resin_density")) {
    float d = server.arg("resin_density").toFloat();
    if (d >= 0.8f && d <= 2.0f && d != resinDensity) {
      resinDensity = d;
      resinRefitAfterDensityChange();   // samples are grams - re-derive the fit
    }
  }
  // 0.17 0-16: normally the moulded constant, but a replaced or different vat
  // can be weighed once from the calibration card.
  if (server.hasArg("vat_empty_g")) {
    float g = server.arg("vat_empty_g").toFloat();
    if (g > 0.0f && g <= VAT_EMPTY_G_MAX) vatEmptyG = g;
  }
  // 08-22: the dashboard now carries this box in the FULL settings form
  // (Settings > Network), so it goes through formCheck like every other
  // toggle - that is what makes unchecking it actually switch the slicer off.
  // formCheck still ignores a partial POST (no form_full), so the old
  // "slicer_on=1" one-liner from a script keeps working and nothing else in
  // the form gets cleared by it.
  slicerModuleOn = formCheck("slicer_on", slicerModuleOn);
  askRefillEnabled = formCheck("ask_refill", askRefillEnabled);
  previewFlip = formCheck("preview_flip", previewFlip);
  uiTimeoutSecs = formLong("ui_timeout", uiTimeoutSecs, 0, 3600);
  /* Dry run yra REZIMAS, ne formos nustatymas: ji jungia atskiras
     /api/config/dry-run (pultas apie ji nieko nesiuncia su „Save config").
     Todel `formCheck` cia melavo: pilnoje formoje laukelio nera, tad kiekvienas
     nustatymu issaugojimas ji tyliai isjungdavo - zmogus pasiruosia sausa
     bandyma, pataiso WiFi nustatyma, ir kitas paleidimas jau su degancia UV
     lempa (ismatuota du kartus is eiles, 2026-09-01, T-114). Ziurim TIK i
     atsiusta reiksme, kad skriptas ir toliau galetu jungti abi puses. */
  if (server.hasArg("dry_run")) {
    String dryArg = server.arg("dry_run");
    // Tuscia reiksme irgi „isjungta": dalis formu neuzdeta varnele siuncia
    // butent taip (`dry_run=`), o suprasti tai kaip „ijunk" reikstu tyliai
    // isjungti UV - ta pati beda, tik apversta (auditas 09-01).
    uvLedEnabled = (dryArg.length() == 0 || dryArg == "0" ||
                    dryArg == "false" || dryArg == "off");
  }
  wifiEnabled = formCheck("wifi_enabled", wifiEnabled);
  webDashboardEnabled = wifiEnabled && formCheck("web_dashboard_enabled", webDashboardEnabled);
  bootUpdateCheckEnabled = formCheck("boot_update_check", bootUpdateCheckEnabled);
  resumeEnabled = formCheck("resume_enabled", resumeEnabled);
  resumePrecise = formCheck("resume_precise", resumePrecise);   // checked = Precise cadence, else Balanced
  pauseLiftMm = formLong("pause_lift", pauseLiftMm, 20, 40);   // 0.17 #82: inspection lift height
  pauseLiftMm = ((pauseLiftMm + 2) / 5) * 5;   // #82: snap to 5 mm so web matches the LCD cycle
  statsPingEnabled = formCheck("stats_ping", statsPingEnabled);
  mqttEnabled = formCheck("mqtt_enabled", mqttEnabled);
  if (!wifiEnabled) mqttEnabled = false;
  mqttHost = formString("mqtt_host", mqttHost, 80);
  mqttPort = formLong("mqtt_port", mqttPort, 1, 65535);
  mqttUser = formString("mqtt_user", mqttUser, 64);
  if (server.hasArg("mqtt_password") && server.arg("mqtt_password").length() > 0) {
    mqttPass = formString("mqtt_password", mqttPass, 64);
  }
  mqttTopic = formString("mqtt_topic", mqttTopic, 64);
  if (mqttTopic.length() == 0) mqttTopic = "TinyMaker";
  connectEnabled = formCheck("connect_enabled", connectEnabled);
  if (!wifiEnabled) connectEnabled = false;
  connectBaseUrl = connectNormalizeBaseUrl(formString("connect_base_url", connectBaseUrl, 128));
  connectPrinterName = formString("connect_printer_name", connectPrinterName, 64);
  if (connectEnabled) {
    connectLeaderboardOptIn = formCheck("connect_leaderboard", connectLeaderboardOptIn);
  }
  if (server.hasArg("connect_auto_backup_set")) {
    connectAutoBackup = formCheck("connect_auto_backup", connectAutoBackup);
  }
  // Live gateway (ships after 1.0.0). The device key is a secret and follows
  // the same rule as the MQTT password and the Telegram token: a blank field
  // keeps what is stored, so the browser never has to hold it to save the rest
  // of the form.
  const bool   gatewayWasEnabled = gatewayEnabled;
  const String gatewayUrlWas     = gatewayBaseUrl;
  const String gatewayKeyWas     = gatewayDeviceKey;
  gatewayEnabled = formCheck("gateway_enabled", gatewayEnabled);
  if (!wifiEnabled) gatewayEnabled = false;
  gatewayBaseUrl = connectNormalizeBaseUrl(formString("gateway_base_url", gatewayBaseUrl, 128));
  if (server.hasArg("gateway_key") && server.arg("gateway_key").length() > 0) {
    gatewayDeviceKey = formString("gateway_key", gatewayDeviceKey, 64);
  }
  // Only when a gateway field actually moved: this handler runs for every
  // settings save, and gatewayConfigChanged() clears the failure streak and
  // asks for an immediate beat - so saving an unrelated setting would cancel a
  // backoff the printer had a good reason for, and hammer a dead server.
  if (gatewayEnabled != gatewayWasEnabled || gatewayBaseUrl != gatewayUrlWas ||
      gatewayDeviceKey != gatewayKeyWas) {
    gatewayConfigChanged();   // a corrected URL or key must not wait out a backoff
  }
  // One notification channel at a time (radio in the form): Telegram OR
  // WhatsApp OR off. Credentials of the inactive channel are kept.
  String ntf = formString("notify_channel", tgEnabled ? "tg" : (waEnabled ? "wa" : (dcEnabled ? "dc" : "none")), 8);
  tgEnabled = wifiEnabled && ntf == "tg";
  waEnabled = wifiEnabled && ntf == "wa";
  dcEnabled = wifiEnabled && ntf == "dc";
  // Token is a secret: only overwrite when a new one is supplied, so a blank
  // field keeps the stored value (same rule as the MQTT password).
  if (server.hasArg("tg_token") && server.arg("tg_token").length() > 0) {
    tgToken = formString("tg_token", tgToken, 64);
  }
  tgChat = formString("tg_chat", tgChat, 32);
  waPhone = formString("wa_phone", waPhone, 20);
  if (server.hasArg("wa_apikey") && server.arg("wa_apikey").length() > 0) {
    waApiKey = formString("wa_apikey", waApiKey, 16);
  }
  if (server.hasArg("dc_webhook") && server.arg("dc_webhook").length() > 0) {
    dcWebhook = formString("dc_webhook", dcWebhook, 200);
    dcWebhook.trim();
  }

  savePrintSettings();
  saveDeviceConfig();
}

void handleApiConfigGet() {
  sendApiOk(configJson());
}

void handleApiConfigSave() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  // Layer height lives in here, and the resume prompt is answered later - see
  // the note at resumeLayerHeightCm. Same reason on restore/defaults below.
  if (rejectIfResumePending()) return;

  bool wifiWasEnabled = wifiEnabled;
  applyConfigRequest();
  tinymakerConnectScheduleBackup();
  mqttClient.disconnect();
  mqttDiscoverySent = false;
  sendApiOk(configJson());
  if (wifiWasEnabled && !wifiEnabled) {
    // WiFi turned off from the browser: the network stack has no runtime
    // teardown path, so reboot to shut the radio down cleanly. The printer
    // is idle here (printerBusy() gate above).
    delay(700); // let the response reach the client first
    tmRestart();
  }
}

// GET /api/config/backup -> the full settings backup as a downloadable file.
// Web-control-gated: the backup contains the MQTT password.
void handleApiConfigBackupGet() {
  if (rejectIfWebControlOff()) return;
  server.sendHeader("Content-Disposition", "attachment; filename=tinymaker-backup.json");
  server.send(200, "application/json", buildConfigBackupJson());
}

// POST /api/config/backup/sd -> write the backup file onto the SD card, so a
// future full USB reflash can offer to restore it at first boot.
void handleApiConfigBackupSd() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) {
    sendApiError(409, "SD card not ready");
    return;
  }
  if (!writeBackupToSd()) {
    sendApiError(500, "could not write the backup to SD");
    return;
  }
  refreshSdBackupCache();
  sendApiOk("\"message\":\"Backup saved to SD (tinymaker-backup.json).\"");
}

// POST /api/config/restore (raw JSON body) -> apply an uploaded backup.
void handleApiConfigRestore() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  String body = server.arg("plain");
  if (body.length() < 10 || backupNum(body, "backupVersion", 0) < 1) {
    sendApiError(400, "not a TinyMaker backup file");
    return;
  }
  bool wifiWasEnabled = wifiEnabled;
  applyConfigBackup(body);
  mqttClient.disconnect();
  mqttDiscoverySent = false;
  tinymakerConnectScheduleBackup();
  sendApiOk(configJson());
  if (wifiWasEnabled && !wifiEnabled) {
    delay(700); // same as the config-save path: reboot to shut the radio down
    tmRestart();
  }
}

// POST /api/config/restore/sd -> apply the backup stored on the SD card
// (tinymaker-backup.json), the same file the first-boot prompt offers after a
// full USB reflash. Lets a user restore without keeping the file on a computer.
void handleApiConfigRestoreSd() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  if (!sdCardReady()) {
    sendApiError(409, "SD card not ready");
    return;
  }
  if (!sdBackupExists()) {
    sendApiError(404, "no backup on the SD card (tinymaker-backup.json)");
    return;
  }
  bool wifiWasEnabled = wifiEnabled;
  if (!restoreFromSdBackup()) {
    sendApiError(500, "could not read the backup from SD");
    return;
  }
  mqttClient.disconnect();
  mqttDiscoverySent = false;
  tinymakerConnectScheduleBackup();
  sendApiOk(configJson());
  if (wifiWasEnabled && !wifiEnabled) {
    delay(700); // same as the config-save path: reboot to shut the radio down
    tmRestart();
  }
}

void resetWebConfigToDefaults() {
  // Factory numbers are the factory resin's, so the name has to follow them -
  // otherwise the row keeps naming a resin whose values are gone (audit 08-16).
  // Everything the printer's own "Back to Default" does - one source, so the
  // two entry points cannot drift (audit 08-16): factory numbers, the factory
  // resin name, its overlay off the card, calibration cleared, lists marked stale.
  // Viskas - bendroje funkcijoje (ir iranginio nustatymai): pulto ir printerio
  // mygtukas atstato tiek pat. Cia lieka tik issaugojimas.
  resetEverythingToFactory();
  saveDeviceConfig();
}

void resetMqttConfigToDefaults() {
  mqttEnabled = false;
  mqttHost = "";
  mqttPort = 1883;
  mqttUser = "";
  mqttPass = "";
  mqttTopic = "TinyMaker";
  saveDeviceConfig();
}

void resetConnectConfigToDefaults() {
  connectEnabled = false;
  connectBaseUrl = "https://connect.tinymakerwifi.com";
  connectPrinterName = "";
  connectLeaderboardOptIn = false;
  connectPrinterPublicId = "";
  connectPublishToken = "";
  connectRecoveryCode = "";
  connectLastStatus = "";
  connectAutoBackup = false;
  connectBackupEpoch = 0;
  saveDeviceConfig();
}

void handleApiConfigDefaults() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;

  resetWebConfigToDefaults();
  tinymakerConnectScheduleBackup();
  sendApiOk(configJson());
}

void handleApiConfigMqttDefaults() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;

  resetMqttConfigToDefaults();
  mqttClient.disconnect();
  mqttDiscoverySent = false;
  tinymakerConnectScheduleBackup();
  sendApiOk(configJson());
}

void handleApiConfigConnectDefaults() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;

  resetConnectConfigToDefaults();
  sendApiOk(configJson());
}

void handleApiConfigDryRun() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;

  bool enabled = server.hasArg("enabled") &&
                 server.arg("enabled") != "0" &&
                 server.arg("enabled") != "false";
  uvLedEnabled = !enabled;
  saveDeviceConfig();
  tinymakerConnectScheduleBackup();
  sendApiOk(configJson());
}

// Kiek liko einamajam paskelbtam etapui. Atsakymuose duodam butent likuti: narsykle
// nuo jo tiksi pati, tad pakartotinis paspaudimas skaitliuko nebeatsuka atgal.
unsigned long phaseRemainMs() {
  if (phaseTotalMs == 0) return 0;
  unsigned long el = millis() - phaseStartMs;
  return (el < phaseTotalMs) ? (phaseTotalMs - el) : 0;
}

bool requestPrintPause(String &error) {
  if (sdJobKind.length() > 0) {   // "busy" here is an SD job, not a print
    error = "printer is not printing";
    return false;
  }
  if (!printerBusy()) {
    error = "printer is not printing";
    return false;
  }
  if (current_state == 5) {
    return true;
  }
  if (print_paused || current_state == 0 || current_state == 4 || current_state == 6 ||
      current_state == 7 || current_state == 8 || current_state == 10) {
    error = "pause is not available in this state";
    return false;
  }

  screen1111();
  const int wasPhase = current_state;   // ka pertraukiam (zr. publishPauseEstimate)
  current_state = 5;
  screen1111_state();
  screen1112();
  gfx2->fillRect(136, 12, 16, 16, 0x8410);
  gfx2->fillTriangle(136, 52, 136, 68, 152, 60, 0x8410);
  gfx2->drawRoundRect(128, 44, 32, 32, 3, 0x8410);
  print_paused = true;
  publishPauseEstimate(wasPhase);   // zr. Motor.ino - kiek dar iki apziuros aukscio
  return true;
}

bool requestPrintResume(String &error) {
  if (sdJobKind.length() > 0) {   // "busy" here is an SD job, not a print
    error = "printer is not paused";
    return false;
  }
  if (printerBusy() && current_state == 7) {
    return true;
  }
  if (!printerBusy() || (current_state != 6 && current_state != 10)) {
    error = "printer is not paused";
    return false;
  }
  /* A resin pause is left only by refilling (V 2026-09-10). Resuming without it used to
     carry on from the old level with lowResinNotified still latched, so the print had no
     low-resin protection left at all - and deciding "1.5 ml will do" means trusting the
     very estimate that had just been off by half. Refilling costs nothing; guessing costs
     the print. The latch is cleared by vatMarkRefilled(). (vatSetFromWeight() would clear
     it too, but the weight route refuses a busy printer, pause included - so during a
     print the only way out is a full refill.) The LCD confirm path marks the refill itself (see
     the OK-on-11113 branch), because the paused screen has no other way to say it. */
  if (current_state == 10 && lowResinNotified) {
    error = "only Stop available, please refill";
    return false;
  }

  current_state = 7;
  screen1111_state();
  webResumePrint = true;
  // Kelias zemyn zinomas jau dabar (plokste stovi pauzes aukstyje), o pats judesys
  // prasidės tik kitame loop() rate - be sio paskelbimo pirmos sekundes butu be skaiciaus.
  {
    float sps = Fast_Lift_Feedrate * steps_mm / 60.0f;
    long dist = labs(stepper.currentPosition() - Position_before_pause);
    phaseStartMs = millis();
    phaseTotalMs = (dist > 0 && sps > 1.0f)
                 ? (unsigned long)((float)dist / sps * 1000.0f) : 0;
    phaseWaitStage = "resume";
  }
  return true;
}

bool requestPrintStop(String &error) {
  if (sdJobKind.length() > 0) {   // "busy" here is an SD job, not a print
    error = "printer is not printing";
    return false;
  }
  if (!printerBusy()) {
    error = "printer is not printing";
    return false;
  }
  if (current_state == 4) {
    return true;
  }

  bool wasHoming = current_state == 0;
  const int wasPhase = current_state;   // ka pertraukiam (zr. publishStopEstimate)
  digitalWrite(LED, LOW);
  screen1111();
  current_state = 4;
  screen1111_state();
  gfx2->fillRect(136, 12, 16, 16, 0x8410);
  gfx2->fillRect(136, 52, 6, 16, 0x8410);
  gfx2->fillRect(146, 52, 6, 16, 0x8410);
  gfx2->drawRoundRect(128, 4, 32, 32, 3, 0x8410);
  print_canceled = true;
  print_paused = false;
  webResumePrint = false;
  if (wasHoming) homing_canceled = true;
  // PO `homing_canceled`: ivertis turi zinoti, ar galutinis pakelimas apskritai bus.
  publishStopEstimate(wasPhase);   // „kada sustos" nuo pirmos sekundes
  return true;
}

String mqttBaseTopic() {
  String base = mqttTopic;
  base.trim();
  if (base.length() == 0) base = "TinyMaker";
  while (base.endsWith("/")) base.remove(base.length() - 1);
  return base;
}

String mqttDeviceId() {
  String id = WiFi.macAddress();
  id.replace(":", "");
  id.toLowerCase();
  return "tinymaker_" + id;
}

String mqttAvailabilityTopic() {
  return mqttBaseTopic() + "/status/availability";
}

const char *mqttFirmwareVersion() {
#ifdef FIRMWARE_VERSION
  return FIRMWARE_VERSION;
#else
  return "unknown";
#endif
}

String mqttDeviceJson() {
  String id = mqttDeviceId();
  String out = "{\"identifiers\":[\"";
  out += id;
  out += "\"],\"name\":\"TinyMaker\",\"manufacturer\":\"TinyMaker\",\"model\":\"TinyMaker MSLA\",\"sw_version\":\"";
  out += mqttFirmwareVersion();
  out += "\"}";
  return out;
}

bool mqttPublishRaw(const String &topic, const String &payload, bool retained = false) {
  return mqttClient.connected() && mqttClient.publish(topic.c_str(), payload.c_str(), retained);
}

void mqttPublishDiscoveryItem(const char *component, const char *objectSuffix, const char *name,
                              const String &stateTopic, const char *extra = "") {
  String id = mqttDeviceId();
  String objectId = id + "_" + objectSuffix;
  String topic = "homeassistant/";
  topic += component;
  topic += "/";
  topic += objectId;
  topic += "/config";

  String payload = "{\"name\":\"";
  payload += name;
  payload += "\",\"unique_id\":\"";
  payload += objectId;
  payload += "\",\"state_topic\":\"";
  payload += stateTopic;
  payload += "\",\"availability_topic\":\"";
  payload += mqttAvailabilityTopic();
  payload += "\",\"payload_available\":\"online\",\"payload_not_available\":\"offline\",\"device\":";
  payload += mqttDeviceJson();
  if (extra && strlen(extra) > 0) {
    payload += ",";
    payload += extra;
  }
  payload += "}";

  mqttPublishRaw(topic, payload, true);
}

void mqttPublishDiscovery() {
  String base = mqttBaseTopic();
  mqttPublishDiscoveryItem("sensor", "state", "State", base + "/status/state");
  mqttPublishDiscoveryItem("binary_sensor", "busy", "Busy", base + "/status/busy",
                           "\"payload_on\":\"ON\",\"payload_off\":\"OFF\"");
  mqttPublishDiscoveryItem("binary_sensor", "dry_run", "Dry run", base + "/status/dry_run",
                           "\"payload_on\":\"ON\",\"payload_off\":\"OFF\"");
  mqttPublishDiscoveryItem("binary_sensor", "sd_ready", "SD ready", base + "/sd/ready",
                           "\"payload_on\":\"ON\",\"payload_off\":\"OFF\"");
  mqttPublishDiscoveryItem("sensor", "wifi_rssi", "WiFi RSSI", base + "/status/wifi_rssi",
                           "\"device_class\":\"signal_strength\",\"unit_of_measurement\":\"dBm\",\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("sensor", "current_layer", "Current layer", base + "/print/current_layer",
                           "\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("sensor", "total_layers", "Total layers", base + "/print/total_layers",
                           "\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("sensor", "resin_used_ml", "Resin used", base + "/print/resin_used_ml",
                           "\"unit_of_measurement\":\"mL\",\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("sensor", "vat_remaining_ml", "Resin left", base + "/vat/remaining_ml",
                           "\"unit_of_measurement\":\"mL\",\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("binary_sensor", "vat_low", "Resin low", base + "/vat/low",
                           "\"payload_on\":\"ON\",\"payload_off\":\"OFF\",\"device_class\":\"problem\"");
  mqttPublishDiscoveryItem("sensor", "running_time_sec", "Running time", base + "/print/running_time_sec",
                           "\"device_class\":\"duration\",\"unit_of_measurement\":\"s\",\"state_class\":\"measurement\"");
  mqttPublishDiscoveryItem("sensor", "remaining_time_sec", "Remaining time", base + "/print/remaining_time_sec",
                           "\"device_class\":\"duration\",\"unit_of_measurement\":\"s\",\"state_class\":\"measurement\"");
  // Lowest free heap since boot - HA graphs it during soak tests (a slow
  // decline = leak). Diagnostic category keeps it out of the main card.
  mqttPublishDiscoveryItem("sensor", "min_free_heap", "Min free heap", base + "/system/min_free_heap",
                           "\"unit_of_measurement\":\"B\",\"state_class\":\"measurement\",\"entity_category\":\"diagnostic\"");
  mqttDiscoverySent = true;
}

void mqttPublishStatus() {
  bool busy = printerBusy();
  bool sdReady = busy ? false : sdCardReady();
  String base = mqttBaseTopic();
  int mqttCurrentLayer = busy ? current_layer : 0;
  int mqttTotalLayers = busy ? layer_counter : 0;
  double mqttResinMl = busy ? resinUsedMl : 0.0;

  mqttPublishRaw(mqttAvailabilityTopic(), "online", true);
  mqttPublishRaw(base + "/status/state", printerStateText(), true);
  mqttPublishRaw(base + "/status/busy", busy ? "ON" : "OFF", true);
  mqttPublishRaw(base + "/status/dry_run", uvLedEnabled ? "OFF" : "ON", true);
  mqttPublishRaw(base + "/status/ip", WiFi.localIP().toString(), true);
  mqttPublishRaw(base + "/status/wifi_rssi", String(WiFi.RSSI()), true);
  mqttPublishRaw(base + "/sd/ready", sdReady ? "ON" : "OFF", true);
  mqttPublishRaw(base + "/print/current_layer", String(mqttCurrentLayer), true);
  mqttPublishRaw(base + "/print/total_layers", String(mqttTotalLayers), true);
  mqttPublishRaw(base + "/print/resin_used_ml", String(mqttResinMl, 1), true);
  mqttPublishRaw(base + "/vat/remaining_ml", String(vatRemaining(), 1), true);
  mqttPublishRaw(base + "/vat/low",
                 vatRemaining() <= (float)lowResinThresholdMl ? "ON" : "OFF", true);
  mqttPublishRaw(base + "/print/running_time_sec", String(currentRunSecs()), true);
  mqttPublishRaw(base + "/print/remaining_time_sec", String(remainingPrintSecs()), true);
  mqttPublishRaw(base + "/system/min_free_heap", String(ESP.getMinFreeHeap()), true);
}

void mqttCallback(char *topic, byte *payload, unsigned int length) {
  String t = topic;
  if (t != "homeassistant/status") return;

  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  if (msg == "online") {
    mqttDiscoverySent = false;
  }
}

bool mqttConnect() {
  if (!mqttEnabled || mqttHost.length() == 0 || WiFi.status() != WL_CONNECTED) return false;

  mqttClient.setServer(mqttHost.c_str(), mqttPort);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(1024);
  mqttClient.setSocketTimeout(1);
  mqttClient.setKeepAlive(120);

  String id = mqttDeviceId();
  bool ok;
  if (mqttUser.length() > 0) {
    ok = mqttClient.connect(id.c_str(), mqttUser.c_str(), mqttPass.c_str(),
                            mqttAvailabilityTopic().c_str(), 0, true, "offline");
  } else {
    ok = mqttClient.connect(id.c_str(), mqttAvailabilityTopic().c_str(), 0, true, "offline");
  }

  if (!ok) return false;
  mqttClient.subscribe("homeassistant/status");
  mqttPublishRaw(mqttAvailabilityTopic(), "online", true);
  mqttDiscoverySent = false;
  mqttLastPublishMs = 0;
  return true;
}

void mqtt_loop() {
  if (!mqttEnabled || mqttHost.length() == 0 || WiFi.status() != WL_CONNECTED) {
    if (mqttClient.connected()) mqttClient.disconnect();
    mqttDiscoverySent = false;
    mqttBackoffMs = 10000;   // reset so re-enabling / reconnecting WiFi retries promptly
    return;
  }

  if (printerBusy()) {
    if (mqttClient.connected()) {
      mqttClient.loop();
      unsigned long now = millis();
      if (now - mqttLastPublishMs >= 10000UL) {
        mqttLastPublishMs = now;
        mqttPublishStatus();
      }
    }
    return;
  }

  if (!mqttClient.connected()) {
    unsigned long now = millis();
    if (now - mqttLastAttemptMs < mqttBackoffMs) return;
    mqttLastAttemptMs = now;
    if (!mqttConnect()) {
      // Broker down: back off 10s -> 5min. mqttConnect() blocks (~socket
      // timeout), so hammering it every 10s briefly freezes the single loop
      // (LCD + web + print) with no on-screen sign - the "hangs silently" bug.
      mqttBackoffMs = min(mqttBackoffMs * 2, 300000UL);
      return;
    }
    mqttBackoffMs = 10000;   // reconnected: back to a snappy retry
  }

  mqttClient.loop();
  if (!mqttDiscoverySent) mqttPublishDiscovery();

  unsigned long now = millis();
  if (now - mqttLastPublishMs >= 5000UL) {
    mqttLastPublishMs = now;
    mqttPublishStatus();
  }
}

void handleApiPrintStart() {
  if (rejectIfWebControlOff()) return;
  // Pirma atsakyk apie nebaigta spaudini: plokste tebera ten, kur nutruko darbas.
  if (rejectIfResumePending()) return;
  /* Be dervos masina nezino, kokia ekspozicija spausdinti: EEPROM tuo metu laiko
     istrinto profilio skaicius. 409, ne 400 - tai busenos konfliktas, kaip
     „printer busy". Narsykle sia eilute parodo be papildomo kodo (startPrint()
     gale yra msg(e.message,true)). Ta pati sarga LCD puseje - ekranas 116. */
  if (resinProfileName.length() == 0) {
    sendApiError(409, "no resin selected - pick a resin before printing");
    return;
  }
  // Low-resin pre-start check (mirrors the LCD screen 114 warning). The
  // browser confirms and retries with force=1.
  if (!server.hasArg("force") && !printerBusy() &&
      vatRemaining() <= (float)lowResinThresholdMl) {
    String out = "\"warning\":\"low_resin\",\"vatRemainingMl\":";
    out += String(vatRemaining(), 1);
    sendApiOk(out);
    return;
  }

  String error;
  if (!queueModelPrint(server.arg("name"), error)) {
    int code = 400;
    if (error == "printer busy") code = 409;
    if (error == "sd card unavailable") code = 503;
    if (error == "model not found") code = 404;
    sendApiError(code, error.c_str());
    return;
  }

  sendApiOk("\"queued\":true");
}

// POST /api/thanks/seen - 1.0.0 K8: the dashboard showed the thank-you ask. Stored on
// the printer, not in the browser, so a second phone or a cleared browser does not
// ask again. Nothing about the payment itself is known or kept here.
void handleApiThanksSeen() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;   // no NVS write in the middle of a lift or homing
  const bool first = markThanksSeen();
  sendApiOk(String("\"thanksSeen\":true,\"first\":") + (first ? "true" : "false"));
}

void handleApiVatRefilled() {
  if (rejectIfWebControlOff()) return;
  vatMarkRefilled();
  String out = "\"vatRemainingMl\":";
  out += String(vatRemaining(), 1);
  sendApiOk(out);
}

// Even light calibration (Settings > Printer > Even light).
//   GET  /api/evenlight   state, the test's times and the calibration history (docs/api.md)
//   POST /api/evenlight   pct=<20 numbers> date= top_ds=   a new calibration, goes into use
//                         use=<i> date=                    take one from the history
//                         delete=<i> date=                 remove one that is not in use
//                         enabled=0|1  measure=0|1  top_ds=<30..600>
// Its own route, not /api/config fields: every change here is one step of its own, and a
// config Save must never carry a stale copy of it.
String evenLightJson() {
  String out = "\"calibrated\":";
  out += evenHistN ? "true" : "false";
  out += ",\"enabled\":";
  out += evenLightEnabled ? "true" : "false";
  out += ",\"measure\":";
  out += evenMeasure ? "true" : "false";
  out += ",\"lagMs\":";
  out += String(evenLagMs);
  out += ",\"date\":\"";
  out += evenHistN ? evenHist[evenUse].date : "";
  out += "\",\"topDs\":";
  out += String(evenTopDs);
  out += ",\"steps\":[";
  for (int k = 0; k < ZONE_STEPS; k++) { if (k) out += ','; out += String(zoneStepPct[k]); }
  out += "],\"pct\":[";
  out += evenPctText(&evenPct[0][0]);
  out += "],\"use\":";
  out += String(evenUse);
  out += ",\"history\":[";
  for (int i = 0; i < evenHistN; i++) {
    if (i) out += ',';
    out += "{\"date\":\"";
    out += evenHist[i].date;
    out += "\",\"topDs\":";
    out += String(evenHist[i].topDs);
    out += ",\"pct\":[" + evenPctText(evenHist[i].pct) + "]}";
  }
  out += "]";
  return out;
}

void handleApiEvenLight() {
  sendApiOk(evenLightJson());
}

void handleApiEvenLightSet() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;   // the interrupted print goes on with the light it began with
  uint8_t m[20];
  const bool newMap = server.hasArg("pct");
  if (newMap && !evenMapParse(server.arg("pct"), m)) {
    sendApiError(400, "pct: 20 numbers of 20..100, the weakest place 100");
    return;
  }
  long top = evenTopDs;
  if (server.hasArg("top_ds")) {
    top = server.arg("top_ds").toInt();
    if (top < EVEN_TOP_DS_MIN || top > EVEN_TOP_DS_MAX) {
      sendApiError(400, "top_ds: 30..600");
      return;
    }
  }
  if (server.arg("enabled") == "1" && !newMap && !evenHistN) {
    sendApiError(409, "not calibrated");
    return;
  }
  // The date goes with the number: another browser may have changed the list meanwhile.
  const bool del = server.hasArg("delete");
  int pick = -1;
  if (del || server.hasArg("use")) {
    const String n = server.arg(del ? "delete" : "use");
    if (n.length() == 1 && n[0] >= '0' && n[0] < '0' + evenHistN) pick = n[0] - '0';
    if (pick < 0 || server.arg("date") != evenHist[pick].date) {
      sendApiError(409, "the calibration history has changed");
      return;
    }
    if (del && evenLightEnabled && pick == evenUse) {
      sendApiError(409, "this calibration is in use");
      return;
    }
  }
  if (newMap) evenAdd(m, server.arg("date"), top);
  else if (del) evenDrop(pick);
  else if (pick >= 0) { evenUse = pick; evenLightEnabled = true; evenApply(); }
  evenTopDs = top;
  if (server.hasArg("measure")) evenMeasure = server.arg("measure") == "1";
  if (server.hasArg("enabled") && evenHistN) evenLightEnabled = server.arg("enabled") == "1";
  saveDeviceConfig();
  tinymakerConnectScheduleBackup();   // the map is part of the settings backup
  sendApiOk(evenLightJson());
}

// POST /api/vat/weight  body: grams=<full vat on the scale>
// 0.17 0-16: the mark answers "full or not", a scale answers "how much". Its own
// route rather than a /api/config field, because it is a one-shot action - as a
// form field every later Save would re-apply the same stale weighing (and a
// partial config POST is how the printer lost all its toggles twice in August).
void handleApiVatWeight() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  float grams = server.arg("grams").toFloat();
  if (!(grams > 0 && grams <= VAT_EMPTY_G_MAX)) { sendApiError(400, "weigh the full vat in grams"); return; }
  if (vatEmptyG <= 0) { sendApiError(409, "weigh the empty vat first (Print settings)"); return; }
  if (grams < vatEmptyG) { sendApiError(400, "that is lighter than the empty vat"); return; }
  vatSetFromWeight(grams);
  String out = "\"vatRemainingMl\":";
  out += String(vatRemaining(), 1);
  sendApiOk(out);
}

// R-cal (0.17): turn one weighed print into the white-pixel -> ml correction.
// The user posts the GRAMS the scale measured (vat before minus vat after); the
// factor is measured_ml / lastPrintRawMl, so it never compounds with the factor
// already in force. Idle-only (rejectIfBusy) - it rewrites the number every
// resin reading depends on, and lastPrintRawMl belongs to a FINISHED print.
// "reset=1" restores the uncalibrated 1.0 without needing a print.
/*
 * R-cal: pasverti spaudiniai priklauso DERVAI, ne masinai.
 *
 * Ismatuota 2026-08-24: suvedus du pavyzdzius ir perjungus profili ju nebelieka,
 * o grizus atgal nebera ir tu, kurie buvo suvesti anksciau. Rasem i bendra
 * irenginio atminti, o `applyResinProfile` ta pacia atminti perrasydavo is
 * profilio failo - kuriame pavyzdziu niekada nebuvo. Tad kalibracija
 * nepergyvendavo ne vieno dervos perjungimo.
 *
 * Sprendimas be naujos mechanikos: tas pats kelias, kuriuo veikia „issaugoti i
 * si profili". Kviesti BUTINA po kiekvieno kalibracija keiciancio veiksmo -
 * pavyzdzio, tankio ir atstatymo.
 */
static void resinPersistToActiveProfile() {
  ResinProfileInfo info;
  if (!resinProfileInfo(resinProfileName, info)) return;
  writeResinProfile(resinProfileName, info.display);
}

void handleApiResinCalibrate() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;

  if (server.arg("reset") == "1") {          // "reset=0" must NOT wipe it
    resinClearCalibration();
    saveDeviceConfig();
    resinPersistToActiveProfile();      // atstatymas irgi priklauso dervai
    tinymakerConnectScheduleBackup();
    sendApiOk("\"factor\":1.000,\"fixedMl\":0.00,\"reset\":true");
    return;
  }

  // Explicit slot: the dashboard has two equal sample rows, so it says WHICH one
  // it is writing. No guessing - resinAddSample's "keep the widest pair" logic
  // only makes sense when the printer picks the slot itself.
  if (server.hasArg("slot")) {
    int slot = server.arg("slot").toInt();
    if (slot != 1 && slot != 2) { sendApiError(400, "slot must be 1 or 2"); return; }
    bool clear = server.arg("clear") == "1";
    float raw = server.arg("raw").toFloat();
    float g   = server.arg("grams").toFloat();
    if (!clear) {
      if (!(raw > 0.05f && raw < 500.0f)) {
        sendApiError(400, "estimate must be a positive number of ml");
        return;
      }
      if (!(g > 0.0f && g < 5000.0f)) {
        sendApiError(400, "grams must be a positive number");
        return;
      }
      // A sample the geometry cannot explain at all is a mis-entry - catch it
      // before it enters a slot, exactly like the auto path does.
      float ml = g / resinDensity;
      if (ml < 0.2f * raw || ml > 3.0f * raw + RESIN_FIXED_MAX) {
        String e = "measured " + String(ml, 2) + " ml vs an estimate of " +
                   String(raw, 2) + " ml - too far apart; check the numbers";
        sendApiError(400, e.c_str());
        return;
      }
      // Same implied-slope gate as the non-slot path: a sample no fit could
      // ever accept must not slip into a slot silently (auditor find, 08-11).
      float implied = (ml - resinFixedMl) / raw;
      if (!(implied >= RESIN_CAL_MIN && implied <= RESIN_CAL_MAX)) {
        String e = "that would mean a x" + String(implied, 2) +
                   " correction - outside the sane range; check the numbers";
        sendApiError(400, e.c_str());
        return;
      }
    }
    resinSetSample(slot, clear ? -1 : raw, clear ? -1 : g);
    bool two = calRawA > 0 && calMeasA > 0 && calRawB > 0 && calMeasB > 0;
    saveDeviceConfig();
    resinPersistToActiveProfile();      // kitaip perjungimas ji nusluos
    tinymakerConnectScheduleBackup();
    sendApiOk("\"factor\":" + String(resinCalFactor, 3) +
              ",\"fixedMl\":" + String(resinFixedMl, 2) +
              ",\"twoPoint\":" + String(two ? "true" : "false") +
              ",\"slot\":" + String(slot) +
              ",\"cleared\":" + String(clear ? "true" : "false"));
    return;
  }

  // Density alone: the user weighed a known volume (vat to its marker, or a
  // syringe). It is a measurement, not a sample - it takes no print, so it is
  // answered before the "needs a finished print" gate below.
  if (server.hasArg("density") && !server.hasArg("grams")) {
    float d = server.arg("density").toFloat();
    if (!(d >= 0.8f && d <= 2.0f)) {
      sendApiError(400, "density must be between 0.8 and 2.0 g/ml");
      return;
    }
    resinDensity = d;
    resinRefitAfterDensityChange();   // samples are grams - re-derive the fit
    saveDeviceConfig();
    resinPersistToActiveProfile();      // tankis - taip pat dervos savybe
    tinymakerConnectScheduleBackup();
    sendApiOk("\"density\":" + String(resinDensity, 3) +
              ",\"factor\":" + String(resinCalFactor, 3) +
              ",\"fixedMl\":" + String(resinFixedMl, 2));
    return;
  }

  // `raw` = the estimate this sample belongs to. Normally it is the last
  // print, still in memory; passing it explicitly lets an older measurement
  // be re-entered (the printer only ever remembers the LAST estimate, so
  // without this a cleared or superseded sample was gone for good).
  float rawMl = server.hasArg("raw") ? server.arg("raw").toFloat() : lastPrintRawMl;
  if (server.hasArg("raw") && !(rawMl > 0.05f && rawMl < 500.0f)) {
    sendApiError(400, "estimate must be a positive number of ml");
    return;
  }
  if (!(rawMl > 0)) {
    sendApiError(409, "no finished print to calibrate against - print something first");
    return;
  }
  float grams = server.hasArg("grams") ? server.arg("grams").toFloat() : 0.0f;
  if (!(grams > 0.0f)) {
    sendApiError(400, "grams must be a positive number");
    return;
  }

  // The density box lives in the same card, so accept it here too - otherwise a
  // freshly typed density is ignored until the user also saves the config form.
  if (server.hasArg("density")) {
    float d = server.arg("density").toFloat();
    if (d >= 0.8f && d <= 2.0f) resinDensity = d;   // fitas vyksta cia pat, zemiau
  }
  float measuredMl = grams / resinDensity;
  // A sample the model cannot explain at all (more than ~3x the geometry, or a
  // fraction of it) is a mis-entry - reject before it enters the fit.
  if (measuredMl < 0.2f * rawMl || measuredMl > 3.0f * rawMl + RESIN_FIXED_MAX) {
    String e = "measured " + String(measuredMl, 2) + " ml vs an estimate of " +
               String(rawMl, 2) + " ml - too far apart; check the grams";
    sendApiError(400, e.c_str());
    return;
  }

  // Reject BEFORE storing: a sample the model cannot explain (implied slope
  // outside 0.5-2.0) is a mis-entry. Letting it into a slot would keep poisoning
  // later fits while the API still answered "ok".
  float implied = (measuredMl - resinFixedMl) / rawMl;
  if (!(implied >= RESIN_CAL_MIN && implied <= RESIN_CAL_MAX)) {
    String e = "that would mean a x" + String(implied, 2) +
               " correction - outside the sane range; check the grams";
    sendApiError(400, e.c_str());
    return;
  }

  resinAddSample(rawMl, grams);            // slotuose - GRAMAI (zr. TinyMaker.ino)
  bool twoPoint = resinFitCalibration();
  saveDeviceConfig();
  tinymakerConnectScheduleBackup();
  String out = "\"factor\":" + String(resinCalFactor, 3) +
               ",\"fixedMl\":" + String(resinFixedMl, 2) +
               ",\"twoPoint\":" + String(twoPoint ? "true" : "false") +
               ",\"samples\":" + String((calRawA > 0 ? 1 : 0) + (calRawB > 0 ? 1 : 0)) +
               ",\"estimatedMl\":" + String(rawMl, 2) +
               ",\"measuredMl\":" + String(measuredMl, 2);
  sendApiOk(out);
}

// 0-33: remote answers to the boot resume prompt. All three only queue a
// flag consumed by loop() at screen 427 - lift moves the motor, and motor
// moves never run inside an HTTP handler. 409 once the prompt is gone (a
// press at the printer consumes it; remote loses by design - the presser
// at the machine can SEE the vat, the remote user cannot).
void handleApiResume(char action) {
  if (rejectIfWebControlOff()) return;
  if (screen != 427) {
    sendApiError(409, "no pending resume - the prompt was already answered");
    return;
  }
  webResumeAction = action;
  sendApiOk("\"queued\":true");
}

void handleApiPrintPause() {
  if (rejectIfWebControlOff()) return;
  String error;
  if (!requestPrintPause(error)) {
    sendApiError(409, error.c_str());
    return;
  }

  sendApiOk("\"paused\":true,\"etaMs\":" + String(phaseRemainMs()) +
            ",\"stage\":\"" + phaseWaitStage + "\"");
}

void handleApiPrintResume() {
  if (rejectIfWebControlOff()) return;
  String error;
  if (!requestPrintResume(error)) {
    sendApiError(409, error.c_str());
    return;
  }

  sendApiOk("\"resumeQueued\":true,\"etaMs\":" + String(phaseRemainMs()) +
            ",\"stage\":\"" + phaseWaitStage + "\"");
}

void handleApiPrintStop() {
  if (rejectIfWebControlOff()) return;
  String error;
  if (!requestPrintStop(error)) {
    sendApiError(409, error.c_str());
    return;
  }

  // Ivertis keliauja SU ATSAKYMU: narsykle nuo cia skaiciuoja pati ir nebepriklauso
  // nuo apklausu, kurios stabdymo metu kaip tik danziausiai nespeja (V 08-18).
  // LIKUTIS, ne visa trukme: antra karta paspaudus Stop printeris nieko is naujo
  // neskelbia (current_state jau 4), o sena „visa trukme" grazintu skaitliuka atgal.
  sendApiOk("\"stopping\":true,\"etaMs\":" + String(phaseRemainMs()) +
            ",\"stage\":\"" + phaseWaitStage + "\"");
}

// Base64 of a byte buffer into out (caller sizes it: len*4/3 + pad + nul).
static void liveBase64(const uint8_t *in, int len, char *out) {
  static const char T[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  int o = 0;
  for (int i = 0; i < len; i += 3) {
    uint32_t n = (uint32_t)in[i] << 16;
    if (i + 1 < len) n |= (uint32_t)in[i + 1] << 8;
    if (i + 2 < len) n |= in[i + 2];
    out[o++] = T[(n >> 18) & 63];
    out[o++] = T[(n >> 12) & 63];
    out[o++] = (i + 1 < len) ? T[(n >> 6) & 63] : '=';
    out[o++] = (i + 2 < len) ? T[n & 63] : '=';
  }
  out[o] = 0;
}

// GET /api/live/slices?since=k - the P-live 3D stack (0.17). View-only and
// RAM-only (no SD touch), so - unlike /api/files/layer - it is allowed to answer
// mid-print: that is the whole point, a browser opened while printing gets the
// growing 3D here. Returns the LIVE_GW x LIVE_GH 1-bit silhouettes in slots
// [since, captured); the browser delta-fetches when status.liveCaptured grows.
// Streamed chunked so the worst case (36 slices ~= 29 KB at 80x60) never allocates a big
// String on the print-time heap.
void handleApiLiveSlices() {
  bool live = printerBusy() && liveBuf && liveN > 0;
  int cap = live ? liveCaptured : 0;
  int since = server.hasArg("since") ? server.arg("since").toInt() : 0;
  if (since < 0) since = 0;
  if (since > cap) since = cap;
  // Pre-loaded stack: the FULL fetch also carries the slots above `captured` -
  // they hold the model's own silhouettes, which is the un-printed part the
  // browser draws as a ghost. Deltas keep returning only real captures, so a
  // freshly exposed layer overwrites its pre-loaded slot.
  // liveReady: homing'o metu pilno steko NEATIDUODAM - zr. paaiskinima prie veliavos.
  int last = (live && livePrefilled && liveReady && since == 0) ? liveN : cap;
  float modelH = live ? layer_counter * Layer_Height : 0;

  server.setContentLength(CONTENT_LENGTH_UNKNOWN);   // chunked
  server.send(200, "application/json", "");
  String head = "{\"ok\":true,\"live\":";
  head += live ? "true" : "false";
  head += ",\"gw\":";       head += String(LIVE_GW);
  head += ",\"gh\":";       head += String(LIVE_GH);
  head += ",\"n\":";        head += String(live ? liveN : 0);
  head += ",\"captured\":"; head += String(cap);
  head += ",\"prefilled\":"; head += (live && livePrefilled && liveReady) ? "true" : "false";
  head += ",\"since\":";    head += String(since);
  head += ",\"layers\":";   head += String(live ? layer_counter : 0);
  head += ",\"modelH\":";   head += String(modelH, 2);
  head += ",\"model\":\"";  head += jsonEscape(live ? String(foldersel_long) : String(""));
  head += "\",\"slices\":[";
  server.sendContent(head);
  char b64[LIVE_SLICE_BYTES * 4 / 3 + 8];   // 600 -> 800 chars + nul
  for (int k = since; k < last; k++) {
    if (!netRoom()) return;   // left unfinished: the browser takes it as failed
    liveBase64(liveBuf + (size_t)k * LIVE_SLICE_BYTES, LIVE_SLICE_BYTES, b64);
    server.sendContent(k > since ? ",\"" : "\"");
    server.sendContent(b64);
    server.sendContent("\"");
  }
  server.sendContent("]}");
  server.sendContent("");   // terminate the chunked body
}

// GET /api/screen - what the printer's own UI screen says right now (plan item
// API-screen). Text only, from the gfx2 mirror (UiTextMirror.h): the screen
// number, whether the backlight is blanked, and every text run still visible,
// top to bottom. Pictures and button colours are not included. Read-only, so
// no web-control or CSRF gate, the same as /api/status.
void handleApiScreen() {
  MirroredST7735 *m = gfx2Mirror;
  uint8_t order[UI_MIRROR_SEGS];
  for (uint8_t i = 0; i < m->nseg; i++) order[i] = i;
  for (uint8_t i = 1; i < m->nseg; i++) {            // insertion sort: top-down, then left-right
    uint8_t k = order[i]; int j = i - 1;
    while (j >= 0 && (m->seg[order[j]].top > m->seg[k].top ||
           (m->seg[order[j]].top == m->seg[k].top && m->seg[order[j]].x > m->seg[k].x))) {
      order[j + 1] = order[j]; j--;
    }
    order[j + 1] = k;
  }
  String out = "{\"screen\":";
  out += String(screen);
  out += ",\"blanked\":";
  out += (uiBlanked || uiDimmedPrint) ? "true" : "false";
  out += ",\"lines\":[";
  bool first = true;
  for (uint8_t i = 0; i < m->nseg; i++) {
    const UiTextSeg &g = m->seg[order[i]];
    // Fake-bold badges ("DR", "NEW") print every letter twice, 1 px apart:
    // report that as one run, not "D","D","R","R".
    bool dup = false;
    for (uint8_t k = 0; k < i && !dup; k++) {
      const UiTextSeg &h = m->seg[order[k]];
      dup = h.y == g.y && abs(h.x - g.x) <= 1 && strcmp(h.txt, g.txt) == 0;
    }
    if (dup) continue;
    if (!first) out += ",";
    first = false;
    char head[64];
    snprintf(head, sizeof(head), "{\"x\":%d,\"y\":%d,\"color\":\"#%04X\",\"text\":\"",
             g.x, g.y, g.color);
    out += head;
    out += jsonEscape(String(g.txt));
    out += "\"}";
  }
  out += "]}";
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", out);
}

// GET /api/wifi - saved networks (SSIDs only, never passwords) and the mode.
// POST /api/wifi/forget?slot=N - drop one (1-based, as the boot menu numbers them).
// Forgetting the network in use keeps the link up; it is just not rejoined later.
void handleApiWifiGet() {
  String out = "{\"ownWifi\":";
  out += wifiApActive() ? "true" : "false";
  if (wifiApActive()) { out += ",\"ownWifiName\":\""; out += jsonEscape(wifiApSsid()); out += "\""; }
  out += ",\"max\":";
  out += String(WIFI_SAVED_MAX);
  out += ",\"networks\":[";
  bool first = true;
  String cur = WiFi.status() == WL_CONNECTED ? WiFi.SSID() : String("");
  for (int i = 0; i < WIFI_SAVED_MAX; i++) {
    if (!wifiSavedSsid[i].length()) continue;
    if (!first) out += ",";
    first = false;
    out += "{\"slot\":" + String(i + 1) + ",\"ssid\":\"" + jsonEscape(wifiSavedSsid[i]) +
           "\",\"current\":" + (wifiSavedSsid[i] == cur ? "true" : "false") + "}";
  }
  out += "]}";
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", out);
}

void handleApiWifiForget() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;           // an NVS write stalls the flash cache mid-exposure
  int slot = server.arg("slot").toInt();
  if (slot < 1 || slot > WIFI_SAVED_MAX || !wifiSavedSsid[slot - 1].length()) {
    sendApiError(404, "no saved network in that slot");
    return;
  }
  wifiSavedForget(slot - 1);
  handleApiWifiGet();
}

void handleApiStatus() {
  bool busy = printerBusy();
  bool connected = WiFi.status() == WL_CONNECTED;
  bool sdReady = busy ? false : sdCardReady();
  int statusCurrentLayer = busy ? current_layer : 0;
  int statusTotalLayers = busy ? layer_counter : 0;
  double statusResinMl = busy ? resinUsedMl : 0.0;

  // "ok":true is the browser's integrity mark: api() rejects a 200 whose JSON
  // lacks it as a truncated/garbled body. Status and the boot-anim list were
  // the two JSON answers built without it.
  String out = "{\"ok\":true,";
  out.reserve(2560);   // 153 appends, polled mid-print; a failed one is silent
                       // Ismatuota 08-18: blogiausias realus atsakymas (100 simboliu
                       // modelio vardas) ~1,8 KB, tad su atsarga - vienas augimas
                       // reikstu realloc'a kas apklausa, o heap fragmentuojasi.
                       // SD-last prideda dar viena modelio varda (iki ~160 B).
                       // Perteklius atlaisvinamas iskart po issiuntimo.
  out += "\"firmwareVersion\":\"";
#ifdef FIRMWARE_VERSION
  out += jsonEscape(FIRMWARE_VERSION);
#else
  out += "unknown";
#endif
  out += "\",\"firmwareBuild\":\"";
#ifdef GIT_REV
  out += jsonEscape(GIT_REV);
#endif
  out += "\",\"buildDate\":\"";
  out += __DATE__ " " __TIME__;  // compile moment - shown on Settings > About
  // Content hash of the dashboard itself (same value the page is served with).
  // The firmware version does not identify the page: a web-only change ships a
  // new dashboard under an unchanged version, so a bug report needs this too.
  out += "\",\"dashEtag\":\"";
#ifdef DASHBOARD_ETAG
  out += DASHBOARD_ETAG;
#else
  out += "dev";
#endif
  out += "\",\"busy\":";
  out += busy ? "true" : "false";
  /* Priimamas failas. `busy` cia SAMONINGAI neliecamas: jis rakina spausdinimo
     valdiklius ir jo prasme yra „sukasi spaudinys ar SD darbas", o priemimas trunka
     sekundes ir baigiasi ispakavimu, kuris `busy` uzsideda pats. Antram irenginiui
     uztenka atskiro zodzio - jis nieko nerakina, tik paaiskina tyla. */
  out += ",\"receiving\":";
  out += uploadReceiving() ? "true" : "false";
  if (uploadReceiving() && uploadRxName.length()) {
    out += ",\"receivingName\":\"";
    out += jsonEscape(uploadRxName);
    out += "\"";
  }
  out += ",\"paused\":";
  out += print_paused ? "true" : "false";
  out += ",\"pausing\":";
  out += current_state == 5 ? "true" : "false";
  out += ",\"resuming\":";
  out += current_state == 7 ? "true" : "false";
  out += ",\"stopping\":";
  out += current_state == 4 ? "true" : "false";
  out += ",\"dryRun\":";
  out += uvLedEnabled ? "false" : "true";
  out += ",\"canPause\":";
  out += (busy && !print_paused && current_state >= 1 && current_state <= 3) ? "true" : "false";
  out += ",\"canResume\":";
  out += (current_state == 6 || current_state == 10) ? "true" : "false";
  // Its own field, not a false canResume: that would hide Resume AND lock the
  // "VAT refilled" button (busy && !canResume) - the one button this state needs.
  out += ",\"refillPending\":";
  out += (current_state == 10 && lowResinNotified) ? "true" : "false";
  out += ",\"canStop\":";
  out += (busy && current_state != 4 && current_state != 8) ? "true" : "false";
  out += ",\"state\":\"";
  out += jsonEscape(printerStateText());
  out += "\",\"stateCode\":";
  // 9 = Waiting before exposure. Internally the layer stays in state 1 - pause,
  // stop and the estimates treat the wait as part of the exposure phase.
  out += String((exposureWaiting && current_state == 1) ? 9 : current_state);
  // 1-32/1-33: what the SD job (if any) is doing - lets EVERY dashboard show
  // "Deleting/Importing X" instead of the presser knowing and observers guessing.
  out += ",\"sdJob\":\"";
  out += sdJobKind;
  out += "\",\"sdJobName\":\"";
  out += jsonEscape(sdJobName);
  // SD-prog: how far it is. The printer's screen has always shown this; the
  // dashboards only ever got the noun. 0/0 = this job has no count.
  out += "\",\"sdJobDone\":";
  out += sdJobDone;          // String() temporaries add nothing here, and this
  out += ",\"sdJobTotal\":"; // answer is built for every client every 2 s
  out += sdJobTotal;
  out += ",\"importFail\":";   // null, or the last failed import since boot
  if (sdImportFails > 0) {
    out += "{\"n\":";
    out += sdImportFails;
    out += ",\"name\":\"";
    out += jsonEscape(sdImportFailName);
    out += "\"}";
  } else {
    out += "null";
  }
  /* Ar derva pasirinkta. Turi buti BUTENT cia, o ne /api/config: pultas
     apklausia /api/status kas 2 s, o config'a skaito tik atsidaromas - antras
     atidarytas pultas apie profilio istrynima kitaip nesuzinotu ir rodytu
     aktyvu Start mygtuka darbui, kuri printeris atmes (08-17). */
  out += ",\"resinSet\":";
  out += (resinProfileName.length() ? "true" : "false");
  /* Sliceris irgi CIA, ne vien /api/config: pultas ji skaito is apklausos
     (statusData.slicerOn), o config'a - tik atsidarant. Be sitos eilutes
     slicerio kortele visada rodytu „not active", nors jungiklis butu ijungtas,
     ir modulio ant gelezies isvis nebutu imanoma isbandyti. /api/config lauka
     paliekam - ji skaito nustatymu forma (rado lygiagreti sesija, 08-17). */
  out += ",\"slicerOn\":";
  out += (slicerModuleOn ? "true" : "false");
  // 0-33: the boot resume prompt is up - the dashboard offers the same three
  // answers remotely. Valid ONLY while screen 427 shows (any button press at
  // the printer consumes it - the safety rule: remote resume only while the
  // machine is provably untouched since power-on).
  out += ",\"resumePending\":";
  if (screen == 427) {
    out += "{\"model\":\"";
    out += jsonEscape(String(resumeFolder));
    out += "\",\"layer\":";
    out += String(resumeLayer);
    out += ",\"total\":";
    out += String(resumeTotal);
    out += "}";
  } else {
    out += "null";
  }
  // Phase countdown - curing/lifting/dropping mid-print, plus the final lift
  // (state 4 Canceling / 8 Finished) and the pause/resume travels (state 5
  // Pausing / 7 Resuming), whose durations are computed from distance and
  // speed. Total 0 = unknown; the dashboard shows no number then.
  {
    bool phased = busy && phaseTotalMs > 0 &&
                  ((current_state >= 1 && current_state <= 5) ||
                   current_state == 7 || current_state == 8);
    // Etapo VARDAS (0.17, V 08-18): be jo pultas nezino, ar dar baigiamas judesys,
    // ar jau keliama plokste - o tai du skirtingi skaiciai ir du skirtingi sakiniai.
    // Tuscia = eiline sluoksnio faze (Curing/Lifting/Dropping).
    // Vardas skelbiamas visada, kai printeris uzimtas - jis nepriklauso nuo to, ar
    // etapas turi trukme. Nutraukus per ekspozicija judesio likutis yra 0 (ji
    // nutruksta tuoj pat), o pranesimas vis tiek turi pasakyti, KURIS etapas bega.
    out += ",\"waitStage\":\"";
    out += busy ? phaseWaitStage : "";
    out += "\"";
    out += ",\"phaseTotalMs\":";
    out += String((unsigned long)(phased ? phaseTotalMs : 0));
    out += ",\"phaseElapsedMs\":";
    out += String((unsigned long)(phased ? millis() - phaseStartMs : 0));
  }
  out += ",\"layerHeight\":";
  out += String(Layer_Height, 2);
  out += ",\"wifiRssi\":";
  out += connected ? String(WiFi.RSSI()) : String(0);
  out += ",\"wifiText\":\"";
  out += connected ? String(WiFi.RSSI()) + " dBm" : String("Offline");
  out += "\",\"ip\":\"";
  out += connected ? WiFi.localIP().toString() : String("-");
  out += "\",\"sdReady\":";
  out += sdReady ? "true" : "false";
  out += ",\"sdText\":\"";
  out += busy ? String("Locked") : (sdReady ? String("Ready") : String("Missing"));
  out += "\",\"sdRev\":";   // 0-28: SD content revision (numeric, no quotes)
  out += String(sdRev);
  out += ",\"sdLostAt\":";
  out += String(sdLostAt);
  out += ",\"lifetimePrintSecs\":";
  out += String(totalPrintSecs);
  out += ",\"printsOk\":";           // 1.0.0 K8: finished real prints
  out += String(printsOkCount);
  // SD-last: which model printed last and how it ended (null = none on record).
  out += ",\"lastPrint\":";
  if (lastPrintResult != LP_NONE && lastPrintName.length() > 0) {
    out += "{\"name\":\"";
    out += jsonEscape(lastPrintName);
    out += "\",\"result\":\"";
    out += lastPrintResultName(lastPrintResult);
    out += "\",\"at\":";
    out += lastPrintEpoch;
    out += "}";
  } else {
    out += "null";
  }
  out += ",\"thanksSeen\":";
  out += thanksSeen ? "true" : "false";
  out += ",\"lifetimePrintTime\":\"";
  out += formatDuration(totalPrintSecs);
  out += "\",\"uvLedSecs\":";
  out += String(currentUvLedSecs());
  out += ",\"uvLedTime\":\"";
  out += formatDuration(currentUvLedSecs());
  // 0-30 reset-reason telemetry: why the last boot happened, and the last
  // recorded mid-print death (null = none on record).
  out += "\",\"bootReason\":\"";
  out += resetReasonName((uint8_t)bootResetReason);
  out += "\",\"lastCrash\":";
  if (crashSeen) {
    out += "{\"reason\":\"";
    out += resetReasonName(crashReason);
    out += "\",\"layer\":";
    out += String(crashLayer);
    out += ",\"epoch\":";
    out += String(crashEpoch);
    out += "}";
  } else {
    out += "null";
  }
  out += ",\"model\":\"";
  out += busy ? jsonEscape(String(foldersel_long)) : String("");
  out += "\",\"previewCached\":";   // 0-19: RAM preview available mid-print
  out += previewCacheBuf ? "true" : "false";
  out += ",\"currentLayer\":";
  out += String(statusCurrentLayer);
  out += ",\"totalLayers\":";
  out += String(statusTotalLayers);
  // P-live: how many 3D silhouettes the printer has captured so far. A browser
  // with no local slices polls /api/live/slices when liveCaptured grows.
  out += ",\"liveN\":";
  out += String(busy ? liveN : 0);
  out += ",\"liveCaptured\":";
  out += String(busy ? liveCaptured : 0);
  out += ",\"layerText\":\"";
  out += String(statusCurrentLayer) + " / " + String(statusTotalLayers);
  out += "\",\"resinUsedMl\":";
  out += String(statusResinMl, 1);
  // Resin shown like layers: "used / total ml". Total = the fresh model
  // estimate when one exists, otherwise a running per-layer average
  // (needs a few layers to settle; base layers skew it high at first).
  double statusResinTotal = -1;
  if (busy) {
    if (resinNeedForModelMl > 0) statusResinTotal = resinNeedForModelMl;
    else if (current_layer >= 3)
      // R-cal: the plate-film offset is charged once at print start - project only
      // the per-layer part, then add it back (dividing it blew the total up ~300x).
      statusResinTotal = resinFixedMl +
                         (resinUsedMl - resinFixedMl) / current_layer * layer_counter;
  }
  out += ",\"resinText\":\"";
  if (statusResinTotal > 0)
    out += String(statusResinMl, 1) + " / ~" + String(statusResinTotal, 1) + " ml";
  else
    out += String(statusResinMl, 1) + " ml";
  out += "\",\"runSecs\":";
  out += String(currentRunSecs());
  out += ",\"runTime\":\"";
  out += formatDuration(currentRunSecs());
  out += "\",\"remainingSecs\":";
  out += String(remainingPrintSecs());
  out += ",\"remainingTime\":\"";
  out += formatDuration(remainingPrintSecs());
  out += "\",\"webControl\":";
  out += webDashboardRuntimeEnabled() ? "true" : "false";
  out += ",\"askRefill\":";
  out += askRefillEnabled ? "true" : "false";
  out += ",\"evenLight\":";
  out += evenLightEnabled ? "true" : "false";
  out += ",\"vatRemainingMl\":";
  out += String(vatRemaining(), 1);
  out += ",\"vatText\":\"";
  out += String(vatRemaining(), 1) + " ml\",\"vatGrams\":";
  // R-cal: grams as their OWN field - vatText stays byte-identical for the demo
  // shim and any older dashboard; the browser appends the grams itself.
  out += String(vatRemaining() * resinDensity, 1);
  out += ",\"vatLow\":";
  out += (vatRemaining() <= (float)lowResinThresholdMl) ? "true" : "false";
  // Heap/uptime instrumentation - the 1.0.0 stability yardstick.
  // minFreeHeap = lowest free heap since boot (leak detector);
  // maxAllocHeap = largest allocatable block (fragmentation indicator).
  out += ",\"freeHeap\":";
  out += String(ESP.getFreeHeap());
  out += ",\"minFreeHeap\":";
  out += String(ESP.getMinFreeHeap());
  out += ",\"maxAllocHeap\":";
  out += String(ESP.getMaxAllocHeap());
  // Z endstop as the printer sees it RIGHT NOW. The sensor is optical, and a
  // homing run ends only when this reads true - so when homing fails, this one
  // field says whether the sensor ever reported "home" (stray light / wiring)
  // or whether the carriage lost steps. Readable without moving anything.
  out += ",\"endstop\":";
  out += digitalRead(end_stop) ? "true" : "false";
  // Where the printer thinks the plate is, in steps and in mm above the HOME
  // position (not above the LCD - the physical zero is where the plate was
  // levelled). zKnown is false until a homing run has reached the endstop since
  // boot: the step counter starts at 0 wherever the carriage happens to stand,
  // so an unhomed reading would claim "at home" for a plate parked up top. A
  // power-loss resume restores a checkpointed, deliberately down-biased count -
  // an estimate, not a measurement - so it does not set the flag either.
  out += ",\"zSteps\":";
  out += String(stepper.currentPosition());
  out += ",\"zMm\":";
  out += String(stepper.currentPosition() / steps_mm, 2);
  out += ",\"zKnown\":";
  out += zHomed ? "true" : "false";
  out += ",\"uptimeSecs\":";
  out += String(millis() / 1000UL);
  out += "}";

  server.send(200, "application/json", out);
}

// Include GIT_REV when available: experimental builds often share one SemVer,
// and a version-only tag can make the browser keep stale dashboard HTML.
String pageEtag() {
  // Content hash of the gzipped dashboard (DASHBOARD_ETAG, from
  // gen_dashboard_gz.py) - changes iff the page changes, so it invalidates the
  // browser cache exactly when needed, and never on a dirty rebuild that left
  // the page untouched (same GIT_REV used to yield a stale 304).
  String etag = "\"";
#ifdef DASHBOARD_ETAG
  etag += DASHBOARD_ETAG;
#else
  etag += "dev";
#endif
  etag += "\"";
  return etag;
}

void handleRootPage() {
  if (server.header("If-None-Match") == pageEtag()) {
    server.send(304, "text/html", "");
    return;
  }
  // The dashboard is one static, version-agnostic page (web/dashboard.html),
  // gzipped at build time into dashboard_html_gz.h. #fwVersion / #fwBuild fill
  // from /api/status at runtime, so the whole page is one pre-compressed blob.
  // Let the browser cache it and revalidate with a tiny 304 - crucial mid-print,
  // when the network is serviced in short windows and a full reload would crawl.
  server.sendHeader("ETag", pageEtag());
  server.sendHeader("Cache-Control", "no-cache");
  server.sendHeader("Content-Encoding", "gzip");
  server.sendHeader("Vary", "Accept-Encoding");
  server.setContentLength(DASHBOARD_HTML_GZ_LEN);
  server.send(200, "text/html", "");
  sendPieces((const uint8_t *)DASHBOARD_HTML_GZ, DASHBOARD_HTML_GZ_LEN);
}

// ===================================================================================
// Self-update: check GitHub Pages for a newer firmware and pull-and-flash it.
// version.txt is two lines: latest version + direct firmware.bin URL.
// Reached from the Update screen (421) and, since 0.11.0, from the dashboard
// Update tab (idle + Web control gate, see otaWebAllowed()).
// ===================================================================================
String otaLatestVer = "";   // latest version from the signed manifest
String otaSha256Expected = "";  // signature-verified SHA-256 of that firmware.bin
// State of the last check: 0=unknown, 1=checking, 2=up-to-date, 3=update available, 4=error
int otaState = 0;

// Compare two "MAJOR.MINOR.PATCH" strings. >0 if a>b, <0 if a<b, 0 if equal.
// Tolerates a leading "v"/"V" (e.g. a version.txt copied from a git tag name) -
// without this, "v0.8.0" would parse as 0.0.0 and silently report "Up to date".
static int cmpSemver(const char *a, const char *b) {
  return tmCmpSemver(a, b);   // tm_pure.h
}

unsigned long otaCheckedAt = 0;   // millis() of the last successful check

// ---- Self-update authenticated by OUR signature, not GitHub's cert (0.18) ---
//
// firmware.bin is not secret - it is public - but what these bytes BECOME is
// total: they are flashed into the app partition and rebooted into. So the one
// question is "did WE publish exactly these bytes?", and the answer must not
// depend on anything we do not control.
//
// HOW IT WORKS NOW. release.py signs, with our private key, a tiny manifest
// (update.json / firmware-<ver>.json): the version and the SHA-256 of that
// firmware.bin. The printer carries the matching PUBLIC key (update_pubkey.h).
// It fetches the manifest, verifies the ECDSA-P256 signature, and only then
// trusts that SHA-256. It streams the .bin to the flash partition while hashing
// it, and activates the image only if the hash matches the signed value. Forge
// anything - manifest, hash or bytes - and the signature no longer verifies.
//
// WHY THE TRANSPORT IS setInsecure() ON PURPOSE. Authenticity comes from the
// signature, so the TLS certificate no longer has to be trusted. This is the
// whole point of the change: 0.17 pinned GitHub's Let's Encrypt certificate,
// and when GitHub served a different certificate authority in
// some regions the printer refused every update and said "could not verify
// GitHub" (Garry, 09-22). A signature does not care which CA GitHub uses today.
// A man-in-the-middle can still see or block the download - both harmless: the
// bytes are public, and a blocked update just fails closed.
//
// The URL is still built by us (otaTrustedBase + a fixed name), never taken
// from the manifest, so a forged manifest cannot redirect the fetch elsewhere.
//
// FAIL CLOSED on purpose: if the signature does not verify, updates stop and the
// printer says so. USB flashing and "install from file" still work. Failing open
// is how you flash someone else's code.
//
// TWO KEYS (1.0.6). The printer carries a primary and a backup public key and
// accepts a signature from either. Everything is signed with the primary; the
// backup takes over only if the primary is lost or leaked, so the fleet keeps
// updating instead of needing a reflash by hand. A leaked primary stays trusted
// until a release signed with the backup drops it from update_pubkey.h.
//
// The slicer file list (lib/slicer-X.Y.Z.sha256) is signed the same way since
// 1.0.6 (SL-sign), with its own message prefix - see handleApiLibSlicerCheck.

// Extract a JSON string field ("key":"value") from a small trusted-shape
// manifest. Not a general JSON parser: the manifest is our own fixed shape.
// Tolerates whitespace around the colon, so a pretty-printed manifest
// ("key": "value") parses too - json.dumps writes ": " by default, and a
// no-space parser silently returned "" and refused every update (hardware
// test 09-22).
static String otaJsonField(const String &body, const char *key) {
  String pat = String("\"") + key + "\"";
  int i = body.indexOf(pat);
  if (i < 0) return "";
  i += pat.length();
  int n = body.length();
  while (i < n && (body[i] == ' ' || body[i] == '\t')) i++;
  if (i >= n || body[i] != ':') return "";
  i++;
  while (i < n && (body[i] == ' ' || body[i] == '\t')) i++;
  if (i >= n || body[i] != '"') return "";
  i++;
  int j = body.indexOf('"', i);
  if (j < 0) return "";
  return body.substring(i, j);
}

// Verify an ECDSA-P256 signature (DER, base64) over msg. True only if it
// matches one of UPDATE_PUBKEYS (primary or backup). This is the whole trust
// decision: everything downstream hangs off a true here.
static bool sigOkAnyKey(const String &msg, const String &sigB64) {
  unsigned char hash[32];
  mbedtls_sha256_ret((const unsigned char *)msg.c_str(), msg.length(), hash, 0);

  unsigned char sig[80];   // a P-256 DER signature is at most 72 bytes
  size_t sigLen = 0;
  if (mbedtls_base64_decode(sig, sizeof(sig), &sigLen,
        (const unsigned char *)sigB64.c_str(), sigB64.length()) != 0)
    return false;

  bool ok = false;
  for (size_t k = 0; k < sizeof(UPDATE_PUBKEYS) / sizeof(UPDATE_PUBKEYS[0]) && !ok; k++) {
    mbedtls_pk_context pk;
    mbedtls_pk_init(&pk);
    if (mbedtls_pk_parse_public_key(&pk, (const unsigned char *)UPDATE_PUBKEYS[k],
          strlen(UPDATE_PUBKEYS[k]) + 1) == 0)
      ok = (mbedtls_pk_verify(&pk, MBEDTLS_MD_SHA256, hash, 32, sig, sigLen) == 0);
    mbedtls_pk_free(&pk);
  }
  return ok;
}

// The canonical update message. release.py builds the same string.
static bool otaSigOk(const String &version, const String &sha256hex, const String &sigB64) {
  return sigOkAnyKey("tinymaker-fw-sig-v1\n" + version + "\n" + sha256hex, sigB64);
}

// Fetch a small manifest from our gh-pages. setInsecure ON PURPOSE (see the
// block above): the caller authenticates the CONTENT with otaSigOk, so the
// certificate does not need to verify. Returns true and fills out on HTTP 200.
static bool otaFetchManifest(const String &url, String &out, uint16_t timeoutMs) {
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient https;
  https.setConnectTimeout(timeoutMs);
  https.setTimeout(timeoutMs);
  if (!https.begin(client, url)) return false;
  int code = https.GET();
  if (code == HTTP_CODE_OK) out = https.getString();
  https.end();
  return code == HTTP_CODE_OK;
}

// The release directory on gh-pages - everything we are willing to flash lives
// under it. Derived from OTA_VERSION_URL so there is one place to change.
static String otaTrustedBase() {
  String b = OTA_VERSION_URL;
  int cut = b.lastIndexOf('/');
  return cut >= 0 ? b.substring(0, cut + 1) : b;
}

// HTTPS, and under that directory. This is what stops a forged version.txt from
// redirecting the flash somewhere else. tm_pure.h holds the actual rule.
static bool otaUrlTrusted(const String &url) {
  return tmUrlUnderBase(url.c_str(), otaTrustedBase().c_str());
}

// Fetch version.txt over HTTPS and work out whether an update is available.
// Blocking (a few seconds); the caller should show "checking..." first.
// A successful result is cached for 5 min so reopening the Update screen
// (or bouncing to/from "Install from file") does not re-block the UI.
void otaCheckLatest(uint16_t timeoutMs) {
  if ((otaState == 2 || otaState == 3) && millis() - otaCheckedAt < 300000UL)
    return;                        // recent successful check - reuse it
  // A FAILED check must be remembered too, or every /api/update GET re-runs
  // the blocking TLS call: the single-threaded loop then stops answering the
  // web UI and the LCD for seconds at a time whenever GitHub is slow.
  if (otaState == 4 && millis() - otaCheckedAt < 60000UL) return;
  otaState = 1;
  otaLatestVer = "";
  otaSha256Expected = "";
  // No cache stamp here: this path is instant, so it costs nothing to retry.
  if (WiFi.status() != WL_CONNECTED) { otaState = 4; return; }

  String man;
  if (!otaFetchManifest(OTA_MANIFEST_URL, man, timeoutMs)) {
    otaState = 4; otaCheckedAt = millis(); return;
  }
  String v   = otaJsonField(man, "version");
  String sha = otaJsonField(man, "sha256");
  String sig = otaJsonField(man, "sig");
  // A bad or unsigned manifest is a failed check, not "up to date": fail closed.
  if (v.length() == 0 || sha.length() != 64 || !otaSigOk(v, sha, sig)) {
    DBGLN("update manifest signature did not verify - ignoring");
    otaState = 4; otaCheckedAt = millis(); return;
  }
  // The version goes into the download URL (firmware-<ver>.bin), so it must be a
  // plain X.Y.Z here - otherwise "update available" would lead to an install
  // that cannot start.
  if (!tmVersionLooksValid(v.c_str())) {
    otaState = 4; otaCheckedAt = millis(); return;
  }
  otaLatestVer = v;
  otaSha256Expected = sha;
#ifdef FIRMWARE_VERSION
  int c = cmpSemver(otaLatestVer.c_str(), FIRMWARE_VERSION);
#else
  int c = 1;
#endif
  otaState = (c > 0) ? 3 : 2;    // newer available vs. already current
  otaCheckedAt = millis();       // cache successful result (see above)
}

void otaCheckLatest() { otaCheckLatest(6000); }

const char *otaLatestVerStr() { return otaLatestVer.c_str(); }
int  otaVersionState()        { return otaState; }
bool otaHasUpdate()           { return otaState == 3 && otaLatestVer.length() > 0; }

void otaBootCheckMaybePrompt() {
  // Never hijack the boot with an update prompt while a power-loss resume is
  // about to start the print (screen 427 -> network_setup() -> print).
  if (resumeBootPending) return;
  if (!bootUpdateCheckEnabled || WiFi.status() != WL_CONNECTED) return;
  otaCheckLatest(2500);
  if (otaHasUpdate()) screenBootUpdatePrompt();
}

// ---- Anonymous install stats ----------------------------------------------
// Once per firmware version (the first boot with WiFi after a flash) the
// printer sends ONE anonymous ping: a SHA-256 hash of the factory MAC, the
// firmware version and the lifetime print hours. Nothing else is sent or
// stored (see the manual). Switchable in Settings; a failed ping is silent
// and retried on the next boot.
String statsHardwareHash() {
  String seed = "TinyMakerWiFi:" + connectHardwareId();
  unsigned char digest[32];
  mbedtls_sha256_ret((const unsigned char *)seed.c_str(), seed.length(), digest, 0);
  char hex[65];
  for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", digest[i]);
  hex[64] = 0;
  return String(hex);
}

void statsPingMaybe() {
  if (!statsPingEnabled || WiFi.status() != WL_CONNECTED) return;
  String cur = connectFirmwareVersion();
  sysPrefs.begin("tinymaker", true);
  String pinged = sysPrefs.getString("statsPingVer", "");
  sysPrefs.end();
  if (pinged == cur) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (!http.begin(client, STATS_PING_URL)) return;
  http.setTimeout(5000);
  http.addHeader("Content-Type", "application/json");
  String body = "{\"id\":\"" + statsHardwareHash() + "\",\"version\":\"" + cur +
                "\",\"hours\":" + String(totalPrintSecs / 3600.0, 1) + "}";
  int code = http.POST(body);
  http.end();
  if (code >= 200 && code < 300) {
    sysPrefs.begin("tinymaker", false);
    sysPrefs.putString("statsPingVer", cur);
    sysPrefs.end();
    DBGLN("Stats ping sent");
  }
}

// Was the last boot an abnormal reset (crash), as opposed to a clean power-on
// or software restart? (0-30 telemetry names live in resetReasonName().)
bool isAbnormalReset() {
  switch (bootResetReason) {
    case ESP_RST_PANIC:
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:
    case ESP_RST_BROWNOUT: return true;
    default:               return false;
  }
}

// The unsent mid-print death has been reported (or was, by an earlier boot).
void clearCrashPending() {
  sysPrefs.begin("tinymaker", false);
  sysPrefs.putBool("crashPend", false);
  sysPrefs.end();
  crashUnsent = false;
}

// Anonymous crash telemetry (GitHub #70): report a mid-print death, an abnormal
// reset or a panic's coredump, so the maintainer sees fleet-wide instability
// without waiting for a user report. Same opt-out as the install ping
// (statsPingEnabled) and the same anonymous hashed id - no IP, name or model
// data. Called once from setup().
// A mid-print death is reported as that event (its reason, layer and time) until
// a report of it goes out - crashUnsent, kept in NVS, so a boot without WiFi (the
// router is often slower than the printer after a power cut) does not lose it.
// Otherwise only THIS boot's reason, with no print data. crashSeen & co. keep the
// last death for the dashboard notice and must not stamp later reports - they
// did, and a panic went out as a 12-day-old "power-on" (V 2026-09-24).
void crashPingMaybe() {
  if (!statsPingEnabled || WiFi.status() != WL_CONNECTED) return;
  if (!crashUnsent && !isAbnormalReset() && crashPc == 0) return;   // nothing worth reporting

  uint8_t  rsn   = crashUnsent ? crashReason : (uint8_t)bootResetReason;
  uint16_t layer = crashUnsent ? crashLayer  : 0;
  uint32_t epoch = crashUnsent ? crashEpoch  : 0;
  uint32_t upS   = crashUnsent ? crashUpS    : bootPrevUpS;
  // Include the crash PC so two different panics on one device (same reason,
  // no layer) are not collapsed into one report by the de-dupe below. An idle reset
  // has no layer, time or PC, so without the uptime every later watchdog on the
  // device would read as the one already sent. A mid-print death keeps its id
  // without it: crashUpS is fixed in NVS, so its retries still de-dupe.
  String eventId = String(epoch) + ":" + String(rsn) + ":" + String(layer) + ":" + String(crashPc);
  if (!crashUnsent) eventId += ":" + String(upS);

  sysPrefs.begin("tinymaker", true);
  String reported = sysPrefs.getString("crashPingId", "");
  sysPrefs.end();
  if (reported == eventId) {                      // already sent this event
    if (crashUnsent) clearCrashPending();
    return;
  }

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  if (!http.begin(client, CRASH_PING_URL)) return;
  http.setTimeout(5000);
  http.addHeader("Content-Type", "application/json");
  // Backtrace PCs as hex, decoded off-device with addr2line against the elf.
  String bt;
  for (uint8_t i = 0; i < crashBtDepth; i++) {
    char h[10];
    sprintf(h, "%08x", crashBt[i]);
    if (i) bt += " ";
    bt += h;
  }
  char pcHex[10], vaddrHex[10], a0Hex[10], spHex[10], stkHex[10];
  sprintf(pcHex, "%08x", crashPc);
  sprintf(vaddrHex, "%08x", crashExcVaddr);
  sprintf(a0Hex, "%08x", crashA0);
  sprintf(spHex, "%08x", crashSp);
  sprintf(stkHex, "%08x", loopStackLow);
  // Which build crashed (from the coredump) and which build is reporting - the
  // first 16 hex of each firmware.elf SHA-256. The inbox matches them against the
  // released builds, so a self-built copy that calls itself the same version is
  // told apart and the backtrace is decoded with the right elf. The coredump side
  // is kept to hex only: a damaged partition must not break the JSON.
  char runElf[17] = {0};
  esp_ota_get_app_elf_sha256(runElf, sizeof(runElf));
  String elf;
  for (uint8_t i = 0; i < sizeof(crashElf) && crashElf[i]; i++)
    if (isxdigit((unsigned char)crashElf[i])) elf += (char)tolower((unsigned char)crashElf[i]);
  String body = "{\"id\":\"" + statsHardwareHash() +
                "\",\"version\":\"" + connectFirmwareVersion() +
                "\",\"reason\":\"" + String(resetReasonName(rsn)) +
                "\",\"layer\":" + String(layer) +
                ",\"epoch\":" + String(epoch) +
                ",\"task\":\"" + String(crashTask) +
                "\",\"pc\":\"" + pcHex +
                "\",\"cause\":" + String(crashExcCause) +
                ",\"vaddr\":\"" + vaddrHex +
                "\",\"bt\":\"" + bt +
                "\",\"elf\":\"" + elf +
                "\",\"run\":\"" + String(runElf) +
                "\",\"a0\":\"" + a0Hex +
                "\",\"sp\":\"" + spHex +
                "\",\"stk\":\"" + stkHex +
                "\",\"stksz\":" + String((uint32_t)getArduinoLoopTaskStackSize()) +
                ",\"btbad\":" + String(crashBtCorrupt ? 1 : 0) +
                ",\"up\":" + (upS == UINT32_MAX ? String("-1") : String(upS)) + "}";
  int code = http.POST(body);
  http.end();
  if (code >= 200 && code < 300) {
    sysPrefs.begin("tinymaker", false);
    sysPrefs.putString("crashPingId", eventId);
    sysPrefs.end();
    if (crashUnsent) clearCrashPending();
    DBGLN("Crash ping sent");
  }
}

// Download a firmware image over HTTPS and flash it, refusing unless every byte
// hashes to expectedSha (which the caller has already checked came in a signed
// manifest). Streams to the flash partition while hashing - firmware.bin does
// not fit in RAM - and activates the image only on a matching hash. Reboots on
// success. Shared by "Install latest" and the version picker.
void otaVerifiedFlash(const String &url, const String &expectedSha, const char *subtitle) {
  // Last gate before the app partition is overwritten: the URL must be ours, and
  // we must have a hash to hold the bytes to. Refuse rather than guess.
  if (!otaUrlTrusted(url) || expectedSha.length() != 64) {
    netMessage("Update refused", "not our release URL");
    delay(1800);
    restoreIdleScreen();
    return;
  }
  netProgressStart("Updating...", subtitle);

  // setInsecure ON PURPOSE: authenticity is the signed hash below, not the cert.
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient https;
  https.setConnectTimeout(15000);
  https.setTimeout(15000);
  if (!https.begin(client, url)) {
    netMessage("Update FAILED", "connect");
    delay(1800); restoreIdleScreen(); return;
  }
  int code = https.GET();
  int len  = https.getSize();
  if (code != HTTP_CODE_OK || len <= 0) {
    https.end();
    netMessage("Update FAILED", code != HTTP_CODE_OK ? String("HTTP " + String(code)).c_str() : "no length");
    delay(1800); restoreIdleScreen(); return;
  }
  otaConfirmNow();   // the running image becomes the fallback - it must not be pending
  if (!Update.begin(len)) {
    https.end();
    netMessage("Update FAILED", "no space");
    delay(1800); restoreIdleScreen(); return;
  }

  mbedtls_sha256_context sh;
  mbedtls_sha256_init(&sh);
  mbedtls_sha256_starts_ret(&sh, 0);
  WiFiClient *stream = https.getStreamPtr();
  // static (1.0.1): off the loopTask stack (8 KB), which the TLS session above
  // already presses on. One update runs at a time, so sharing it is safe.
  static uint8_t buf[1024];
  int remaining = len;
  bool ioOk = true;
  unsigned long lastData = millis();
  while (remaining > 0 && (https.connected() || stream->available())) {
    size_t avail = stream->available();
    if (avail) {
      int n = stream->readBytes(buf, avail > sizeof(buf) ? sizeof(buf) : avail);
      if (n <= 0) { ioOk = false; break; }
      mbedtls_sha256_update_ret(&sh, buf, n);
      if (Update.write(buf, n) != (size_t)n) { ioOk = false; break; }
      remaining -= n;
      netProgressBar(len - remaining, len);
      lastData = millis();
    } else {
      if (millis() - lastData > 15000UL) { ioOk = false; break; }  // stalled
      delay(1);
    }
  }
  unsigned char dig[32];
  mbedtls_sha256_finish_ret(&sh, dig);
  mbedtls_sha256_free(&sh);
  char hex[65];
  for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", dig[i]);
  hex[64] = 0;
  https.end();

  // The image is on the partition but not yet activated. If anything is off -
  // a short/stalled download or a hash that does not match the signed value -
  // abort so it is never booted.
  if (!ioOk || remaining != 0 || !expectedSha.equalsIgnoreCase(hex)) {
    Update.abort();
    netMessage("Update FAILED", ioOk ? "checksum mismatch" : "download error");
    delay(2200); restoreIdleScreen(); return;
  }
  if (!Update.end(true)) {
    netMessage("Update FAILED", Update.errorString());
    delay(2200); restoreIdleScreen(); return;
  }
  netMessage("Update OK", "rebooting");
  delay(800);
  ESP.restart();
}

// Download the latest release and flash it. Reboots on success. The hash was
// signature-verified during otaCheckLatest. 1.0.1: fetch firmware-<ver>.bin, not
// firmware.bin - the CDN caches update.json and firmware.bin separately (up to 10
// min), so right after a release a fresh manifest could meet a stale firmware.bin
// and fail as "checksum mismatch". The versioned name never changes its bytes. The
// URL is built here from our own base, never taken from the manifest.
void otaInstallLatest() {
  if (!otaHasUpdate()) return;
  otaVerifiedFlash(otaTrustedBase() + "firmware-" + otaLatestVer + ".bin", otaSha256Expected, "");
}

// Install a specific "X.Y.Z" hosted as firmware-X.Y.Z.bin on gh-pages. Fetch
// and verify that version's signed manifest (firmware-X.Y.Z.json) first, then
// flash by its signed hash. The URL is built here, never taken from the
// manifest, so it cannot be steered to another host.
void otaInstallVersion(const String &ver) {
  String man;
  if (!otaFetchManifest(otaTrustedBase() + "firmware-" + ver + ".json", man, 8000)) {
    netMessage("Update FAILED", "manifest");
    delay(1800); restoreIdleScreen(); return;
  }
  String v   = otaJsonField(man, "version");
  String sha = otaJsonField(man, "sha256");
  String sig = otaJsonField(man, "sig");
  if (v != ver || sha.length() != 64 || !otaSigOk(v, sha, sig)) {
    netMessage("Update refused", "bad signature");
    delay(2200); restoreIdleScreen(); return;
  }
  otaVerifiedFlash(otaTrustedBase() + "firmware-" + ver + ".bin", sha, ver.c_str());
}

// GET /api/update -> installed/latest versions for the dashboard Update tab.
// Runs the (5-min-cached) version check, so it may block a few seconds.
void handleApiUpdateGet() {
  // Never run the blocking (~5-12 s TLS) version check mid-print - it would
  // stall the print loop's network window. Cached state is returned instead.
  if (!printerBusy()) otaCheckLatest();
  String out = "\"installed\":\"";
#ifdef FIRMWARE_VERSION
  out += FIRMWARE_VERSION;
#else
  out += "unknown";
#endif
  out += "\",\"latest\":\"";
  out += jsonEscape(otaLatestVer);
  out += "\",\"state\":";
  out += String(otaState);
  out += ",\"hasUpdate\":";
  out += otaHasUpdate() ? "true" : "false";
  out += ",\"allowed\":";
  out += otaWebAllowed() ? "true" : "false";
  sendApiOk(out);
}

// POST /api/update/install[?version=X.Y.Z] -> self-update from the dashboard.
// Without ?version installs the latest; with it, that exact hosted version.
void handleApiUpdateInstall() {
  if (rejectIfWebControlOff()) return;
  if (!otaWebAllowed()) {
    sendApiError(409, "updates are blocked while printing");
    return;
  }
  String ver = server.arg("version");
  if (ver.length() > 0) {
    // tm_pure.h - same rule, one place
    if (!tmVersionLooksValid(ver.c_str())) {
      sendApiError(400, "bad version");
      return;
    }
    sendApiOk("\"installing\":\"" + ver + "\"");
    delay(300);   // let the response reach the browser before flashing blocks
    otaInstallVersion(ver);
    return;
  }
  otaCheckLatest();
  if (!otaHasUpdate()) {
    sendApiError(400, "no update available");
    return;
  }
  sendApiOk("\"installing\":\"" + otaLatestVer + "\"");
  delay(300);
  otaInstallLatest();
}

// --- WiFi status badge on the main menu (top-right corner, above the icons):
// three mini signal bars - green = connected, grey = offline. 2 px margin
// from the screen edge so it does not blend into screen frames.
// Called from screen1/2/3 and refreshed periodically from network_loop().
void drawWifiBadge() {
  // Bars end at y10; the menu boxes start at y13, so a clear
  // row always separates the badge from the System-box outline.
  // 1-37 badge row V2: [NEW] [DR] [bubble] [cloud] [bars], packed right-to-
  // left with an 8 px rhythm and NO gaps for absent icons (V pick 07-23:
  // dynamic flow, not static slots). Bold chip letters drawn individually
  // with a 1 px double-strike (a strike over a whole word fuses the built-in
  // font's 1 px letter gaps - earlier finding).
  // The top strip y0-14 is free on the menu screens (boxes start at y15).
  gfx2->fillRect(40, 1, 118, 11, BLACK);
  gfx2->setFont(NULL);            // built-in 6x8 font fits the 11 px row
  gfx2->setTextSize(1);
  int bx = 148;                   // right-edge cursor; wifi bars sit at 148..156
  if (connectEnabled) {
    // (cloud drawn below by the existing block at fixed 123..140; when it is
    // shown the cursor continues from its left edge)
    bx = 124 - 8;
  } else {
    bx = 148 - 8;
  }
  if (tgEnabled || waEnabled || dcEnabled) {
    // One speech bubble for any enabled messenger (TG/WA/Discord), colored
    // like the cloud: lit when WiFi is up, grey when not.
    uint16_t bc = (WiFi.status() == WL_CONNECTED) ? 0x879F : DARKGREY;
    int L = bx - 13;              // bubble body is 13 px wide
    gfx2->fillRoundRect(L, 2, 13, 8, 3, bc);
    gfx2->fillTriangle(L + 3, 9, L + 8, 9, L + 3, 12, bc);
    bx = L - 8;
  }
  if (!uvLedEnabled) {
    // Dry-run "DR" chip (V pick 07-22), 19 px wide.
    int L = bx - 19;
    gfx2->fillRoundRect(L, 1, 19, 11, 2, ORANGE);
    gfx2->setTextColor(BLACK);
    gfx2->setCursor(L + 3, 3); gfx2->print("D");
    gfx2->setCursor(L + 4, 3); gfx2->print("D");
    gfx2->setCursor(L + 11, 3); gfx2->print("R");
    gfx2->setCursor(L + 12, 3); gfx2->print("R");
    bx = L - 8;
  }
  if (otaHasUpdate()) {
    // Firmware update available - a green bold NEW chip, 28 px wide.
    int L = bx - 28;
    gfx2->fillRoundRect(L, 1, 28, 11, 2, GREEN);
    gfx2->setTextColor(BLACK);
    gfx2->setCursor(L + 3, 3);  gfx2->print("N");
    gfx2->setCursor(L + 4, 3);  gfx2->print("N");
    gfx2->setCursor(L + 11, 3); gfx2->print("E");
    gfx2->setCursor(L + 12, 3); gfx2->print("E");
    gfx2->setCursor(L + 19, 3); gfx2->print("W");
    gfx2->setCursor(L + 20, 3); gfx2->print("W");
  }
  gfx2->setTextColor(WHITE);
  if (connectEnabled) {
    uint16_t cloudColor = (WiFi.status() == WL_CONNECTED) ? 0x879F : DARKGREY;
    gfx2->fillCircle(127, 8, 3, cloudColor);
    gfx2->fillCircle(132, 7, 4, cloudColor);
    gfx2->fillCircle(136, 8, 3, cloudColor);
    gfx2->fillRect(126, 8, 12, 3, cloudColor);
  }
  uint16_t c = (WiFi.status() == WL_CONNECTED) ? GREEN : DARKGREY;
  gfx2->fillRect(148, 8, 2, 3, c);   // short bar
  gfx2->fillRect(151, 5, 2, 6, c);   // medium bar
  gfx2->fillRect(154, 2, 2, 9, c);   // tall bar (ends 2 px from the edge)
  gfx2->setFont(&FreeSans8pt7b);     // #17: badge switched to built-in NULL font for the chip letters; restore so later callers (screen2/3/4 menu labels) don't inherit the small 6x8 font
}

// Boot-animation install: the printer pulls a TMB1 file from a trusted URL and
// stores it in the /bootanim library, then makes it the active boot animation.
// The URL is allowlisted to hosts we control (gh-pages default library and the
// configured Connect server) - anything else goes onto the SD card by hand.
//   POST /api/boot-anim/install   body: url=<allowlisted .tmb url>&name=<slug>
String bootAnimMetadataPath(const String &name) {
  return String(BOOTANIM_DIR) + "/" + name + ".json";
}

bool readBootAnimMetadataJson(const String &name, String &json) {
  File f = SD.open(bootAnimMetadataPath(name).c_str());
  if (!f) return false;
  json = "";
  uint32_t sz = f.size();
  json.reserve((sz < 2048 ? sz : 2047) + 1);
  while (f.available() && json.length() < 2048) json += (char)f.read();
  f.close();
  return json.length() > 0 && json.length() < 2048;
}

void appendBootAnimMetadataString(String &out, const String &json, const char *jsonKey, const char *apiKey) {
  String v;
  if (!readJsonStringField(json, jsonKey, v)) return;
  out += ",\"";
  out += apiKey;
  out += "\":\"";
  out += jsonEscape(v);
  out += "\"";
}

void appendBootAnimMetadataFields(String &out, const String &name) {
  String json;
  if (!readBootAnimMetadataJson(name, json)) return;
  appendBootAnimMetadataString(out, json, "source", "source");
  appendBootAnimMetadataString(out, json, "connect_public_id", "connectPublicId");
  appendBootAnimMetadataString(out, json, "connect_url", "connectUrl");
  appendBootAnimMetadataString(out, json, "animation_name", "animationName");
  appendBootAnimMetadataString(out, json, "version", "version");
  appendBootAnimMetadataString(out, json, "checksum_sha256", "checksumSha256");
  appendBootAnimMetadataString(out, json, "original_credits", "originalCredits");
  appendBootAnimMetadataString(out, json, "license", "license");
}

bool writeBootAnimMetadataFile(const String &slug) {
  String publicId = formString("public_id", "", 32);
  String connectUrl = formString("connect_url", "", 160);
  String version = formString("version", "", 32);
  String checksum = formString("checksum_sha256", "", 80);
  String animationName = formString("animation_name", "", 120);
  String credits = formString("original_credits", "", 160);
  String licenseName = formString("license", "", 32);
  SD.remove(bootAnimMetadataPath(slug).c_str());
  if (!publicId.length() && !connectUrl.length() && !version.length() && !checksum.length() &&
      !animationName.length() && !credits.length() && !licenseName.length()) return true;

  File f = SD.open(bootAnimMetadataPath(slug).c_str(), FILE_WRITE);
  if (!f) return false;
  f.print("{\n  \"format_version\": 1,\n  \"source\": \"connect\",\n  \"install_name\": \"");
  f.print(jsonEscape(slug));
  f.print("\"");
  if (publicId.length()) { f.print(",\n  \"connect_public_id\": \""); f.print(jsonEscape(publicId)); f.print("\""); }
  if (connectUrl.length()) { f.print(",\n  \"connect_url\": \""); f.print(jsonEscape(connectUrl)); f.print("\""); }
  if (animationName.length()) { f.print(",\n  \"animation_name\": \""); f.print(jsonEscape(animationName)); f.print("\""); }
  if (version.length()) { f.print(",\n  \"version\": \""); f.print(jsonEscape(version)); f.print("\""); }
  if (checksum.length()) { f.print(",\n  \"checksum_sha256\": \""); f.print(jsonEscape(checksum)); f.print("\""); }
  if (credits.length()) { f.print(",\n  \"original_credits\": \""); f.print(jsonEscape(credits)); f.print("\""); }
  if (licenseName.length()) { f.print(",\n  \"license\": \""); f.print(jsonEscape(licenseName)); f.print("\""); }
  f.print("\n}\n");
  f.close();
  return true;
}

void handleApiBootAnimInstall() {
  if (rejectIfWebControlOff()) return;                       // 403 when web control off
  if (rejectIfBusy()) return;
  if (!sdCardReady())  { sendApiError(503, "sd card unavailable"); return; }
  if (WiFi.status() != WL_CONNECTED) { sendApiError(503, "wifi not connected"); return; }

  String url = server.arg("url");
  url.trim();
  if (!(url.startsWith("http://") || url.startsWith("https://"))) {
    sendApiError(400, "missing or invalid url");
    return;
  }
  // SSRF guard: only pull from hosts we control. Both are ours, so following
  // redirects stays safe; other sources install by copying onto the SD card.
  if (!(url.startsWith("https://slibbinas.github.io/") ||
        (connectBaseUrl.length() > 0 &&
         url.startsWith(connectNormalizeBaseUrl(connectBaseUrl) + "/")))) {
    sendApiError(403, "url host not allowed");
    return;
  }

  String slug = sanitizeSlug(server.arg("name"));

  netProgressStart("Boot animation:", "downloading");

  HTTPClient http;
  WiFiClient plain;
  WiFiClientSecure secure;
  bool ok;
  if (url.startsWith("https://")) { secure.setInsecure(); ok = http.begin(secure, url); }
  else                            { ok = http.begin(plain, url); }
  if (!ok) { sendApiError(502, "could not start download"); netMessage("Boot animation", "download failed"); delay(1200); restoreIdleScreen(); return; }

  http.setTimeout(12000);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (connectPublishToken.length() > 0 &&
      url.startsWith(connectNormalizeBaseUrl(connectBaseUrl) + "/")) {
    http.addHeader("X-TinyMaker-Token", connectPublishToken);
  }
  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    http.end();
    sendApiError(502, (String("download HTTP ") + code).c_str());
    netMessage("Boot animation", "download failed");
    delay(1200); restoreIdleScreen();
    return;
  }

  WiFiClient *stream = http.getStreamPtr();
  int remaining = http.getSize();  // -1 when the length is unknown (chunked)

  // Read the first chunk and verify the TMB1 magic BEFORE we open the target file,
  // so a bad download can't clobber an existing animation of the same name.
  uint8_t buf[1024];
  uint32_t waitStart = millis();
  int first = 0;
  // Accumulate until we have the full 12-byte header (or time out): a slow server
  // can deliver the magic across several small segments, and breaking after the
  // first read would false-reject a valid TMB1 file.
  while (first < 12 && millis() - waitStart < 12000) {
    size_t avail = stream->available();
    if (avail) {
      int n = stream->readBytes(buf + first, avail > sizeof(buf) - first ? sizeof(buf) - first : avail);
      if (n > 0) first += n;
    } else {
      delay(2);
    }
  }
  if (first < 12 || buf[0] != 'T' || buf[1] != 'M' || buf[2] != 'B' || buf[3] != '1') {
    http.end();
    sendApiError(422, "not a TMB1 animation");
    netMessage("Boot animation", "invalid file");
    delay(1200); restoreIdleScreen();
    return;
  }

  // A TMB1 file states its own size, so we know what a complete download weighs
  // before a byte of it lands on the card - and unlike Content-Length, the
  // header is there even when the server sends no length at all. The dimension
  // bounds are the player's own (playTmbByName): outside them the file could
  // never be drawn anyway, and they keep the size below from overflowing.
  uint16_t animW = buf[4] | (buf[5] << 8);
  uint16_t animH = buf[6] | (buf[7] << 8);
  uint16_t animN = buf[8] | (buf[9] << 8);
  if (animW == 0 || animW > 160 || animH == 0 || animH > 80 || animN == 0) {
    http.end();
    sendApiError(422, "not a TMB1 animation");
    netMessage("Boot animation", "invalid file");
    delay(1200); restoreIdleScreen();
    return;
  }
  const size_t expectedBytes = 12 + (size_t)animW * animH * 2 * animN;

  SD.mkdir(BOOTANIM_DIR);
  String savePath = String(BOOTANIM_DIR) + "/" + slug + ".tmb";
  // Siunciam i SALUTI ir i vieta perkeliam tik pilna faila. Anksciau rasyta tiesiai
  // i savePath, o tai reiske, kad diegimas i JAU ESAMA varda pirmiausia sunaikina
  // ta animacija, kuri ten buvo - ir jei siuntimas nutruko, zmogus liko be jos.
  // Ismatuota 08-31 (T-2): nukirstas failas esamu vardu grazina 502, o senoji
  // animacija dingsta is saraso. TMB1 vartai auksciau saugo nuo blogo TIPO (ne TMB
  // failas duoda 422 ir senoji islieka), bet nukirstas failas juos praeina - jo
  // antraste sveika, o trukumas paaiskeja tik pabaigoje. `.part` niekada nepatenka
  // i sarasa: listBootAnims() ima tik tuos, kurie baigiasi ".tmb".
  String partPath = savePath + ".part";
  SD.remove(partPath.c_str());
  File out = SD.open(partPath.c_str(), FILE_WRITE);
  if (!out) { http.end(); sendApiError(500, "sd write failed"); netMessage("Boot animation", "SD write failed"); delay(1200); restoreIdleScreen(); return; }

  const size_t MAX_ANIM_BYTES = 8UL * 1024 * 1024;   // reject runaway/chunked downloads
  bool tooBig = false;
  // `total` skaiciuoja baitus, atejusius IS TINKLO. Jei kortele pilna, `write`
  // grazina (size_t)-1, o total vis tiek sutampa su expectedBytes - ir nukirstas
  // failas butu pervadintas i vieta, istrinant senaji. Ta pati skyle, tik pro
  // kitas duris. FatFile::write klaida = -1 (FatFile.cpp:1529).
  bool writeFail = false;
  size_t total = 0;
  if (out.write(buf, first) != (size_t)first) writeFail = true;
  total += first;
  if (remaining > 0) remaining -= first;

  // Jei jau pirmas gabalas neirasytas, likusiu 2 MB parsisiuntimas nieko
  // nepakeis - tik minute laukimo ir tiek pat bandymu isskirti klasteri
  // pilnoje korteleje. Cikle toks `break` yra, cia jo truko.
  if (writeFail) {
    out.close();
    http.end();
    SD.remove(partPath.c_str());
    sendApiError(507, "sd write failed - card full?");
    netMessage("Boot animation", "SD write failed");
    delay(1200); restoreIdleScreen();
    return;
  }

  // A real grow-only bar: the TMB header just told us the exact payload size
  // (expectedBytes), which beats both Content-Length and the old time-driven
  // wrapping bar - that one cleared and redrew the strip every 120 ms during SD
  // writes (flicker + SPI streak risk). Redraw by bytes, like the other paths.
  size_t shownBytes = 0;
  while (http.connected() && remaining != 0) {
    size_t avail = stream->available();
    if (avail) {
      int n = stream->readBytes(buf, avail > sizeof(buf) ? sizeof(buf) : avail);
      if (n <= 0) break;
      if (out.write(buf, n) != (size_t)n) { writeFail = true; break; }
      total += n;
      if (total > MAX_ANIM_BYTES) { tooBig = true; break; }
      if (remaining > 0) { remaining -= n; if (remaining == 0) break; }
      if (total - shownBytes >= 131072) {    // every 128 KB (anims are ~0.5-2 MB)
        shownBytes = total;
        netProgressBar(total, expectedBytes);
      }
    } else {
      if (!http.connected()) break;
      delay(2);
    }
  }
  out.close();
  http.end();

  if (tooBig || writeFail) {
    SD.remove(partPath.c_str());          // don't leave a giant partial file eating the card
    if (writeFail) {
      sendApiError(507, "sd write failed - card full?");
      netMessage("Boot animation", "SD write failed");
    } else {
      sendApiError(413, "animation too large");
      netMessage("Boot animation", "file too large");
    }
    delay(1200); restoreIdleScreen();
    return;
  }

  // A dropped or stalled connection just ends the loop above, and until now
  // nothing downstream noticed: the partial file was kept, metadata written and
  // ok:true returned, so the printer announced a successful install of a file
  // that stops halfway through playback. Reported from the field on a slow link
  // - a 1.4 MB animation arrived as 538 KB and still looked installed.
  if (total != expectedBytes) {
    SD.remove(partPath.c_str());   // savePath neliestas: senoji to vardo animacija lieka
    String err = "download incomplete - " + String((unsigned long)total) +
                 " of " + String((unsigned long)expectedBytes) + " bytes";
    sendApiError(502, err.c_str());
    netMessage("Boot animation", "download incomplete");
    delay(1200); restoreIdleScreen();
    return;
  }

  // Pilnas failas - tik dabar uzimam vieta. Iki sios eilutes senoji to vardo
  // animacija tebera sveika, tad bet kuris auksciau esantis "return" palieka
  // printeri lygiai tokia bukle, kokia buvo pries diegima.
  //
  // Sena pirma PASITRAUKIA I SALI, o istrinama tik tada, kai naujoji jau savo
  // vietoje. Tiesmukas remove+rename butu ta pati skyle, kuria cia ir taisom,
  // tik siauresne: nepavykus pervadinti zmogus liktu ir be senosios, ir be
  // naujosios. Tas pats rastas kaip commitTempModel() Import.ino - ten jis
  // saugo modeli, cia animacija.
  String backupPath = savePath + ".old";
  SD.remove(backupPath.c_str());
  bool hadOld = SD.exists(savePath.c_str());
  if (hadOld && !SD.rename(savePath.c_str(), backupPath.c_str())) {
    SD.remove(partPath.c_str());
    sendApiError(500, "sd write failed");
    netMessage("Boot animation", "SD write failed");
    delay(1200); restoreIdleScreen();
    return;
  }
  if (!SD.rename(partPath.c_str(), savePath.c_str())) {
    SD.remove(partPath.c_str());
    // `rename` nauja iraso su O_CREAT|O_EXCL (FatFile.cpp:945): jei jis nuluzo
    // JAU sukures iraso, savePath egzistuoja, ir atstatymas atsimustu i ta pati
    // O_EXCL - zmogus liktu tik su .old, kurio niekas nerodo.
    if (hadOld) { SD.remove(savePath.c_str()); SD.rename(backupPath.c_str(), savePath.c_str()); }
    sendApiError(500, "sd write failed");
    netMessage("Boot animation", "SD write failed");
    delay(1200); restoreIdleScreen();
    return;
  }
  if (hadOld) SD.remove(backupPath.c_str());

  // Install only downloads: the active choice stays whatever it was, picking
  // is an explicit act (dashboard pick + Save config, or the printer menu).
  // Auto-selecting here silently overrode the user's choice on every install.
  writeBootAnimMetadataFile(slug);
  sdRev++;  // 0-28
  sendApiOk("\"bytes\":" + String((unsigned long)total) + ",\"name\":\"" + jsonEscape(slug) + "\"");
  netMessage("Boot animation:", bootAnimDisplay(slug).c_str());
  delay(1200);
  restoreIdleScreen();
}

// GET /api/boot-anim - list installed animations + which one is active.
void handleApiBootAnimList() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String names[24];
  int n = listBootAnims(names, 24);
  String selected = bootAnimName;
  if (bootAnimShuffleSelected(selected) && n < 2) selected = "";
  String out = "{\"ok\":true,\"selected\":\"" + jsonEscape(selected) + "\",\"animations\":[";
  for (int i = 0; i < n; i++) {
    if (i) out += ",";
    String path = String(BOOTANIM_DIR) + "/" + names[i] + ".tmb";
    File f = SD.open(path.c_str());
    long sz = f ? (long)f.size() : 0;
    if (f) f.close();
    out += "{\"name\":\"" + jsonEscape(names[i]) + "\",\"display\":\"" +
           jsonEscape(bootAnimDisplay(names[i])) + "\",\"sizeBytes\":" + String(sz);
    appendBootAnimMetadataFields(out, names[i]);
    out += "}";
  }
  out += "]}";
  server.send(200, "application/json", out);
}

// GET/POST /api/files/model/slices - the sampled 36-slice silhouette set the
// dashboard needs for its 3D view, cached next to the model. Re-fetching the
// 36 layer PNGs costs ~37 s (measured 08-12); this file is 21 KB of packed bits
// and loads in well under a second, which is what makes 3D the default view
// instead of a flat thumbnail.
static String slicesUpName, slicesUpPath;
static File slicesUp;
static bool slicesUpBad = false;
static uint32_t slicesUpLen = 0;

void handleApiModelSlicesGet() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = safeModelName(server.arg("name"));
  if (name.length() == 0) { sendApiError(400, "bad model name"); return; }
  // ?hi=1 - detalus kesas (160x120 x72). Laikomas atskirai, tad perjungus
  // varnele abu vaizdai lieka paruosti.
  String sfn = server.arg("hi") == "1" ? "/slicesHi.tmv" : "/slices.tmv";
  File f = SD.open(("/" + name + sfn).c_str());
  if (!f) { sendApiError(404, "no cached slices"); return; }
  // Be revalidacijos tas pats modelio vardas su nauju turiniu 24 h rodytu
  // SENOJO modelio forma - narsykle net nepaklaustu (auditas 08-12).
  server.sendHeader("Cache-Control", "no-cache");
  server.setContentLength(f.size());
  server.send(200, "application/octet-stream", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if ((int)client.write(buf, n) != n || !client.connected()) break;
  }
  f.close();
}

void handleApiModelSlicesUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();
  if (up.status == UPLOAD_FILE_START) {
    slicesUpName = safeModelName(server.arg("name"));
    // safeModelName() niekada negrazina tuscio (fallback "Model"), tad tuscio
    // patikra buvo mirusi - reikia tikros, kaip gretimuose keliuose.
    slicesUpBad = printerBusy() || !sdCardReady() ||
                  !webDashboardRuntimeEnabled() || !validPrintableModel(slicesUpName) ||
                  !requestFromOwnUi();   // #95
    slicesUpLen = 0;
    if (slicesUpBad) return;
    if (!sdPathExists("/" + slicesUpName)) { slicesUpBad = true; return; }
    slicesUpPath = "/" + slicesUpName +
                   (server.arg("hi") == "1" ? "/slicesHi.tmv" : "/slices.tmv");
    SD.remove(slicesUpPath.c_str());
    slicesUp = SD.open(slicesUpPath.c_str(), FILE_WRITE);
    if (!slicesUp || slicesUp.size() != 0) slicesUpBad = true;
  } else if (up.status == UPLOAD_FILE_WRITE) {
    if (slicesUpBad || !slicesUp) return;
    // "TMV2" magic in the first chunk - anything else is not ours.
    if (slicesUpLen == 0 && up.currentSize >= 4 &&
        !(up.buf[0] == 'T' && up.buf[1] == 'M' && up.buf[2] == 'V' && up.buf[3] == '2')) {
      slicesUpBad = true; return;
    }
    slicesUpLen += up.currentSize;
    if (slicesUpLen > 250000u) { slicesUpBad = true; return; }   // 21 KB / 173 KB detalus
    if (slicesUp.write(up.buf, up.currentSize) != up.currentSize) slicesUpBad = true;
  } else if (up.status == UPLOAD_FILE_END || up.status == UPLOAD_FILE_ABORTED) {
    bool opened = (bool)slicesUp;
    // Magic tikrinamas tik kai pirmas gabalas >= 4 B, tad uz ji trumpesnis
    // siuntinys prasprusdavo ir SD likdavo siuksle. Antraste yra 16 B.
    if (slicesUpLen < 16u) slicesUpBad = true;
    if (slicesUp) slicesUp.close();
    if (opened && (slicesUpBad || up.status == UPLOAD_FILE_ABORTED))
      SD.remove(slicesUpPath.c_str());
  }
}

void handleApiModelSlicesUploadDone() {
  bool bad = slicesUpBad, seen = slicesUpLen > 0;
  uint32_t got = slicesUpLen;   // atsakymas rode 0, nes skaitiklis nunulinamas cia
  slicesUpBad = false; slicesUpLen = 0;
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (bad || !seen) { sendApiError(400, "slices upload rejected"); return; }
  // Senos kartos miniatiuros jau nebeskaitomos (jas pakeite preview*s.png),
  // tad turint pjuvius jos tik uzima SD vieta.
  if (slicesUpName.length()) {
    SD.remove(("/" + slicesUpName + "/preview05.png").c_str());
    SD.remove(("/" + slicesUpName + "/preview1.png").c_str());
  }
  sendApiOk("\"bytes\":" + String(got));
}

// GET /lib/three.js - the browser's 3D library, cached on the SD card (V idea
// 08-11). Stored ALREADY gzipped (/lib/three.js.gz, ~170 KB) and served with
// Content-Encoding: gzip, so the ESP only streams bytes - it never compresses
// and never fetches over TLS. Missing file answers 404 and the dashboard
// quietly falls back to the CDN, then to its own renderer.
// v1: senieji kesai buvo irasyti BE turinio patikros, tad jais nebepasitikim -
// naujas vardas juos tiesiog ignoruoja (auditas 08-12).
#define THREE_SD_PATH "/lib/three-v1.js.gz"
#define THREE_SD_LEGACY "/lib/three.js.gz"
// Musu pacio publikuoto /lib/three-0.160.0.min.js.gz SHA-256. Keiciasi TIK
// keliant three.js versija (tada perskaiciuoti ir atnaujinti cia).
static const uint8_t THREE_GZ_SHA[32] = {
  0x6b, 0x52, 0x03, 0x07, 0x6c, 0xd9, 0x81, 0x01,
  0xdb, 0x50, 0xe0, 0xa1, 0x99, 0xea, 0xbf, 0x48,
  0xcd, 0x86, 0x34, 0xd2, 0x46, 0x43, 0x35, 0x1c,
  0xd4, 0x89, 0x87, 0xea, 0xb8, 0xa2, 0xd9, 0x2e
};
void handleLibThree() {
  if (rejectIfBusy()) return;                 // SD belongs to the print
  if (!sdCardReady()) { server.send(503, "text/plain", "sd unavailable"); return; }
  File f = SD.open(THREE_SD_PATH);
  if (!f) { server.send(404, "text/plain", "not cached"); return; }
  server.sendHeader("Content-Encoding", "gzip");
  server.sendHeader("Cache-Control", "max-age=604800, immutable");
  server.setContentLength(f.size());
  server.send(200, "application/javascript", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  // Uzsivere peer'as: WiFiClient::write kartoja 10 x 1 s, o 170 KB = 340
  // gabalu - be sios patikros UI uzsaltu minutems (auditas 08-12).
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if ((int)client.write(buf, n) != n || !client.connected()) break;
  }
  f.close();
}

// GET /api/links - optional owner/maintainer links from SD (/links.json), a small
// JSON array of {"t":label,"u":url}. The file is the device owner's own, placed on
// the card by hand; we only stream it (never write it) and cap the size. No file =>
// 404 and the dashboard header stays exactly as shipped. Gated like the three.js
// read: during a print the SD belongs to the print.
#define LINKS_SD_PATH "/links.json"
#define LINKS_SD_MAX 4096u
void handleApiLinks() {
  if (rejectIfBusy()) return;                 // SD belongs to the print
  if (!sdCardReady()) { server.send(503, "application/json", "[]"); return; }
  File f = SD.open(LINKS_SD_PATH);
  if (!f) { server.send(404, "application/json", "[]"); return; }
  if (f.size() > LINKS_SD_MAX) { f.close(); server.send(413, "application/json", "[]"); return; }
  server.sendHeader("Cache-Control", "no-cache");
  server.setContentLength(f.size());
  server.send(200, "application/json", "");
  uint8_t buf[256];
  int n;
  WiFiClient client = server.client();
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if ((int)client.write(buf, n) != n || !client.connected()) break;
  }
  f.close();
}

// POST /api/lib/three - store the gzipped library the browser already fetched.
// Upload-style handler: the body is written straight to SD in chunks, so a
// 170 KB file costs no heap.
#define THREE_SD_MAX 250000u   // gz ~170 KB; virsijantis siuntinys - siuksle
static File threeUp;
static bool threeUpBad = false;
static uint32_t threeUpLen = 0;
static bool threeUpSeen = false;   // ar sioje uzklausoje ISVIS buvo failas
static mbedtls_sha256_context threeUpSha;
static bool threeUpShaOn = false;
void handleLibThreeUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();
  if (up.status == UPLOAD_FILE_START) {
    // Web control gate kaip visuose rasymo keliuose: be jo bet kuris LAN
    // irenginys irasytu JS moduli, kuri pultas paskui import'ina savo
    // origin'e - tai butu nuolatine skripto injekcija (auditas 08-12).
    threeUpBad = printerBusy() || !sdCardReady() || !webDashboardRuntimeEnabled() ||
                 !requestFromOwnUi();   // #95: kunas i SD rasomas PRIES uzbaigimo funkcija
    threeUpLen = 0;
    threeUpSeen = true;
    if (threeUpBad) return;
    if (!SD.exists("/lib")) SD.mkdir("/lib");
    SD.remove(THREE_SD_PATH);
    threeUp = SD.open(THREE_SD_PATH, FILE_WRITE);
    if (!threeUp || threeUp.size() != 0) { threeUpBad = true; }  // FILE_WRITE = append
    if (!threeUpBad) {
      mbedtls_sha256_init(&threeUpSha);
      mbedtls_sha256_starts_ret(&threeUpSha, 0);
      threeUpShaOn = true;
    }
  } else if (up.status == UPLOAD_FILE_WRITE) {
    if (threeUpBad || !threeUp) return;
    // gzip magic pirmame gabale: is anksto atmetam ne ta turini, kad
    // narsykle nebandytu import'inti siuksles is SD.
    if (threeUpLen == 0 && up.currentSize >= 2 &&
        !(up.buf[0] == 0x1f && up.buf[1] == 0x8b)) { threeUpBad = true; return; }
    threeUpLen += up.currentSize;
    if (threeUpLen > THREE_SD_MAX) { threeUpBad = true; return; }
    if (threeUpShaOn) mbedtls_sha256_update_ret(&threeUpSha, up.buf, up.currentSize);
    if (threeUp.write(up.buf, up.currentSize) != up.currentSize) threeUpBad = true;
  } else if (up.status == UPLOAD_FILE_END || up.status == UPLOAD_FILE_ABORTED) {
    // Trinam TIK jei failas tikrai buvo atidarytas. Anksciau SD.remove
    // vykdavo ir atmetus siuntini spausdinant - FAT rasymas ant bendros SPI
    // vidury spaudinio (auditas 08-12).
    bool opened = (bool)threeUp;
    // Turinio patikra: priimam TIK musu pacio paskelbta faila. Be sito bet
    // kuris LAN irenginys ideda savo JS, kuri pultas vykdo savo origin'e, ir
    // tai islieka po firmware atnaujinimo (auditas 08-12).
    if (threeUpShaOn) {
      uint8_t got[32];
      mbedtls_sha256_finish_ret(&threeUpSha, got);
      mbedtls_sha256_free(&threeUpSha);
      threeUpShaOn = false;
      if (up.status == UPLOAD_FILE_END && memcmp(got, THREE_GZ_SHA, 32) != 0) threeUpBad = true;
    }
    if (threeUp) threeUp.close();
    if (opened && (threeUpBad || up.status == UPLOAD_FILE_ABORTED)) SD.remove(THREE_SD_PATH);
    // Patikrinta kopija vietoje - senoji, nepatikrinta, nebereikalinga.
    else if (opened && SD.exists(THREE_SD_LEGACY)) SD.remove(THREE_SD_LEGACY);
  }
}
void handleLibThreeUploadDone() {
  // Savi gate'ai: POST be multipart kuno upload callback'o IsVIS nekvieicia,
  // tad be siu patikru neautentifikuota uzklausa pasiektu SD spausdinant
  // (auditas 08-12).
  bool bad = threeUpBad, seen = threeUpSeen;
  threeUpBad = false; threeUpSeen = false;   // busena nepersineSa i kita uzklausa
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  if (bad) { sendApiError(400, "upload rejected - checksum or size mismatch"); return; }
  // POST be multipart failo upload callback’o nekvieicia. Anksciau toks
  // kelias grazindavo 200 su esamo failo dydziu - melavo, kad kazka ikele,
  // ir be reikalo lietesi prie SD.
  if (!seen) { sendApiError(400, "no file in request"); return; }
  File f = SD.open(THREE_SD_PATH);
  size_t sz = f ? f.size() : 0;
  if (f) f.close();
  // A truncated upload would be worse than none: the page would load a broken
  // module from SD and never reach the CDN. Anything implausibly small goes.
  if (sz < 50000) { SD.remove(THREE_SD_PATH); sendApiError(400, "upload too small"); return; }
  sendApiOk("\"bytes\":" + String((uint32_t)sz));
}

// ---- Slicer module on the SD card (0.17 SL-mod, 08-22) ---------------------
// Same idea as three.js above: the browser fetches the module from our gh-pages
// once and hands it to the printer, and from then on the slicer works with no
// internet at all. One thing had to differ. three.js is pinned to a SHA-256
// compiled into the firmware - fine for a library we bump once a year, but for
// the slicer it would mean a firmware release AND a reflash for every module
// version, which is exactly why the SD copy was never wired up.
//
// So the printer fetches the expected sums ITSELF, over HTTPS, from the same
// host it already trusts for self-update, and holds them in RAM for the upload
// that follows. The 3.6 MB payload still travels browser -> printer over the
// LAN, where it is fast; only ~400 bytes of manifest cross the internet from
// here. A LAN device can still POST bytes, but they will not match a sum that
// came from our host, so they never stay on the card.
//
// The files are stored ALREADY gzipped (published that way - the browser cannot
// compress them reproducibly, and without reproducible bytes no sum ever
// matches; that was learned with three.js on 08-12) and served with
// Content-Encoding: gzip under their plain names, because the module resolves
// its own satellites by relative name.
#define SLICER_SET_FILES  5   // publikuojamas rinkinys: 4 .js + 1 .wasm
#define SLICER_MAX_FILES  6
#define SLICER_FILE_MAX   4500000u   // sla-web wasm is ~3.4 MB raw, less gzipped
#define SLICER_MANIFEST_MAX 1024     // 5 lines of "<64 hex>  <name>"

struct SlicerSum { char name[48]; uint8_t sha[32]; bool onCard; };
static SlicerSum slicerSums[SLICER_MAX_FILES];
static uint8_t   slicerSumCount = 0;
static String    slicerSumVer;       // which version the sums in RAM belong to
// TinyMakerLab (1.3) travels the same signed road as the slicer, so it shares
// these handlers: /api/lib/lab* is the lab, /api/lib/slicer* the slicer. One
// list at a time sits in RAM; checking the other module simply replaces it.
static bool      slicerSumLab = false;   // the sums in RAM are the lab's
static bool libReqIsLab() { return server.uri().startsWith("/api/lib/lab"); }
static bool libNameIsLab(const String &n) { return n.startsWith("lab-"); }
static uint32_t  slicerSumAt = 0;    // kada tos sumos parsiustos (kesui)
// A failed check is remembered too, like otaCheckLatest does: the dashboard
// runs this path on its own, and each failed try blocks the loop for seconds.
static String    slicerFailVer;      // version whose last check failed ("lab:" in front = the lab's)
static String    slicerFailMsg;      // and the error it got
static uint32_t  slicerFailAt = 0;

// Only the shapes we publish. Anything else never becomes a path.
static bool slicerNameOk(const String &n) {
  if (n.length() < 8 || n.length() > 46) return false;
  if (!(n.startsWith("slicer-") || n.startsWith("sla-web-") || libNameIsLab(n))) return false;
  if (!n.endsWith(".gz")) return false;
  for (size_t i = 0; i < n.length(); i++) {
    char c = n[i];
    bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
              (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_';
    if (!ok) return false;
  }
  return n.indexOf("..") < 0;
}

// "3.1.1" and nothing else - the URL is built here, never taken from the
// request, exactly like otaInstallVersion().
static bool slicerVerOk(const String &v) {
  if (v.length() < 3 || v.length() > 15) return false;
  for (size_t i = 0; i < v.length(); i++)
    if (!((v[i] >= '0' && v[i] <= '9') || v[i] == '.')) return false;
  return v.indexOf("..") < 0;
}

static int slicerSumIndex(const String &name) {
  for (uint8_t i = 0; i < slicerSumCount; i++)
    if (name.equals(slicerSums[i].name)) return i;
  return -1;
}

static bool slicerHexByte(const String &s, size_t at, uint8_t &out) {
  uint8_t v = 0;
  for (int k = 0; k < 2; k++) {
    char c = s[at + k];
    v <<= 4;
    if (c >= '0' && c <= '9') v |= (uint8_t)(c - '0');
    else if (c >= 'a' && c <= 'f') v |= (uint8_t)(c - 'a' + 10);
    else if (c >= 'A' && c <= 'F') v |= (uint8_t)(c - 'A' + 10);
    else return false;
  }
  out = v;
  return true;
}

// Every file of THIS module on the card that the new manifest does not name.
// Without this the card would collect another 3.6 MB per released version. The
// other module's files are not in the list either - they must stay.
static void slicerPruneOld() {
  File dir = SD.open("/lib");
  if (!dir) return;
  // Two passes: collecting the names first keeps us from removing entries while
  // the directory is still being walked.
  // 20, ne 12: viena versija = 5 failai, tad su 12 kortele, kurioje uzsileziojo
  // trys senos versijos, per viena praejima neissivalytu (auditas 08-22).
  String doomed[20];
  uint8_t n = 0;
  while (n < 20) {
    File e = dir.openNextFile();
    if (!e) break;
    char nm[101];
    nm[0] = 0;
    e.getName(nm, sizeof(nm));
    bool isDir = e.isDirectory();
    e.close();
    String name(nm);
    if (isDir || !slicerNameOk(name) || libNameIsLab(name) != slicerSumLab) continue;
    if (slicerSumIndex(name) < 0) doomed[n++] = name;
  }
  dir.close();
  for (uint8_t i = 0; i < n; i++) SD.remove(("/lib/" + doomed[i]).c_str());
}

// GET /api/lib/slicer - which version the card actually holds. Read off the
// filenames, so it answers with no internet and with no manifest in RAM: this
// is what the dashboard shows as "Installed", and what tells it whether the
// module will come up at all when GitHub is unreachable.
void handleApiLibSlicerStatus() {
  // BUSY PIRMA, SD tik paskui. sdCardReady() nera nekaltas skaitymas: nepavykus
  // SD.open("/") jis daro pilna SD.begin() ant bendros VSPI, o si vieta
  // pasiekiama vidury spaudinio - uztenka atsidaryti Settings > Update, ir
  // pulto slmRefresh() sita kvies (auditas 08-22, blokuojantis radinys).
  if (printerBusy()) { sendApiError(409, "printer is busy"); return; }
  if (!sdCardReady()) { sendApiOk("\"version\":\"\",\"files\":0"); return; }
  File dir = SD.open("/lib");
  if (!dir) { sendApiOk("\"version\":\"\",\"files\":0"); return; }
  String ver = "";
  uint8_t files = 0;
  const bool lab = libReqIsLab();
  const uint8_t setFiles = lab ? 1 : SLICER_SET_FILES;   // the lab is one file
  while (true) {
    File e = dir.openNextFile();
    if (!e) break;
    char nm[101];
    nm[0] = 0;
    e.getName(nm, sizeof(nm));
    bool isDir = e.isDirectory();
    e.close();
    String name(nm);
    if (isDir) continue;
    if (lab) {                         // lab-X.Y.Z.js.gz
      if (!libNameIsLab(name) || !name.endsWith(".js.gz") || !slicerNameOk(name)) continue;
      files++;
      ver = name.substring(4, name.length() - 6);
      continue;
    }
    if (!(name.startsWith("slicer-") || name.startsWith("sla-web-"))) continue;
    files++;
    // The wasm carries the version the whole set is pinned to; the loaders are
    // named after it, so one file is enough to name the set.
    if (name.startsWith("sla-web-") && name.endsWith(".wasm.gz") &&
        slicerNameOk(name))
      ver = name.substring(8, name.length() - 8);
  }
  dir.close();
  // A HALF-copied set must not read as installed. An interrupted upload used to
  // leave the wasm on the card and nothing else, and the dashboard would then
  // say "3.1.1 on the printer" for a slicer that cannot start without internet
  // (auditas 08-22). The published set is five files; fewer means not installed.
  if (files < setFiles) ver = "";
  sendApiOk("\"version\":\"" + ver + "\",\"files\":" + String(files) +
            ",\"complete\":" + String(files >= setFiles ? "true" : "false"));
}

// Atsakymas pultui: ka rinkinys turi ir ko kortelej dar nera. Bendras kesuotam
// ir sviezei parsiustam manifestui, kad abu keliai atsakytu vienodai.
static void slicerAnswerFiles(const String &ver) {
  String out = "\"version\":\"" + ver + "\",\"files\":[";
  for (uint8_t i = 0; i < slicerSumCount; i++) {
    if (i) out += ",";
    out += "{\"name\":\"";
    out += slicerSums[i].name;
    out += "\",\"onCard\":";
    out += slicerSums[i].onCard ? "true" : "false";
    out += "}";
  }
  out += "]";
  sendApiOk(out);
}

// Fetch a small text file from our gh-pages into out, at most maxLen bytes.
// setInsecure ON PURPOSE: the caller authenticates the content by signature.
// The limit is enforced WHILE reading, not after: a chunked answer has no
// length, and getString() would pull an unbounded body into the heap of an
// ESP32 without PSRAM (audit 08-22). Returns the HTTP code, a negative value
// if the connection failed, or SLICER_FETCH_TOO_BIG past the limit. Both
// timeouts are set: without setConnectTimeout the HTTPClient default adds
// 5 s on top, and the loop (screen, buttons) is blocked meanwhile (audit 08-22).
#define SLICER_SIG_MAX 128          // base64 of a DER P-256 signature: at most 96
#define SLICER_FETCH_TOO_BIG 9413
static int slicerFetchSmall(const String &url, String &out, uint32_t maxLen) {
  out = "";
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient https;
  // HTTP/1.0: the answer cannot be chunked. The loop below reads the raw
  // stream, so chunk headers would end up inside the signed text and the
  // signature would never match (audit 12-05; GitHub Pages sends a plain
  // Content-Length today, measured, but that is not a promise).
  https.useHTTP10(true);
  if (!https.begin(client, url)) return -1;
  https.setConnectTimeout(4000);
  https.setTimeout(6000);
  int code = https.GET();
  if (code != HTTP_CODE_OK) { https.end(); return code; }
  int len = https.getSize();
  if (len > (int)maxLen) { https.end(); return SLICER_FETCH_TOO_BIG; }
  WiFiClient *st = https.getStreamPtr();
  uint8_t buf[129];
  uint32_t got = 0, t0 = millis();
  while (st && https.connected() && got <= maxLen && millis() - t0 < 6000) {
    size_t avail = st->available();
    if (!avail) {
      if (len >= 0 && got >= (uint32_t)len) break;
      delay(1);
      continue;
    }
    int rd = st->read(buf, avail > 128 ? 128 : avail);
    if (rd <= 0) break;
    buf[rd] = 0;                    // our lists and signatures are ASCII, no NULs
    got += rd;
    out += (const char *)buf;
    if (len >= 0 && got >= (uint32_t)len) break;
  }
  https.end();
  if (got > maxLen) { out = ""; return SLICER_FETCH_TOO_BIG; }
  return code;
}

// The slicer list signature: ECDSA over "tinymaker-slicer-sig-v1\n<ver>\n<sha256
// of the list>", the same keys as the firmware update. scripts/sign_slicer.py
// builds the same message. CRs are dropped before hashing on both sides, so a
// list stored with CRLF somewhere on the way still verifies; the list is parsed
// line by line, so CRs carry no meaning in it.
// The lab's list carries its own prefix: a slicer list can never pass for one.
static bool slicerListSigOk(const String &ver, String body, String sig, bool lab) {
  body.replace("\r", "");
  sig.trim();
  unsigned char h[32];
  mbedtls_sha256_ret((const unsigned char *)body.c_str(), body.length(), h, 0);
  char hex[65];
  for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", h[i]);
  hex[64] = 0;
  return sigOkAnyKey(String(lab ? "tinymaker-lab-sig-v1\n" : "tinymaker-slicer-sig-v1\n") + ver + "\n" + String(hex), sig);
}

// POST /api/lib/slicer/check  (ver=X.Y.Z)
// Pulls lib/slicer-X.Y.Z.sha256 off gh-pages and remembers the sums, then tells
// the dashboard which of the files the card already holds - so a printer that
// is already up to date uploads nothing at all.
void handleApiLibSlicerCheck() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;                 // TLS handshake blocks the loop
  const bool lab = libReqIsLab();
  if (!lab && !slicerModuleOn) { sendApiError(409, "slicer module is off"); return; }
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  if (WiFi.status() != WL_CONNECTED) { sendApiError(503, "no internet"); return; }
  String ver = server.arg("ver");
  if (!slicerVerOk(ver)) { sendApiError(400, "bad version"); return; }

  // Ta pati versija per minute - antra karto neiname. Du blokuojantys TLS
  // kreipiniai (sarasas ir parasas) cia gali uztrukti iki kelioliktos sekundziu,
  // o si kelia paleidzia AUTOMATIKA, ne zmogus, tad kartojimosi tikimybe
  // didesne nei OTA (auditas 08-22). otaCheckLatest kesuoja del lygiai tos
  // pacios priezasties - ir sekme, ir nesekme.
  const String failKey = (lab ? "lab:" : "") + ver;
  if (slicerSumCount && slicerSumLab == lab && slicerSumVer == ver && slicerSumAt &&
      millis() - slicerSumAt < 60000UL) {
    slicerAnswerFiles(ver);
    return;
  }
  if (slicerFailAt && slicerFailVer == failKey && millis() - slicerFailAt < 60000UL) {
    sendApiError(502, slicerFailMsg.c_str());
    return;
  }
  // WHO SAYS THESE FILES ARE OURS: our signature (SL-sign, 1.0.6), not GitHub's
  // TLS certificate. This list decides which JS and wasm bytes may land on the
  // card and then run under the dashboard's name, so it must be authentic. Until
  // 1.0.5 that came from a pinned GitHub certificate (slicer_ca.h) - which breaks
  // the day GitHub serves another certificate authority (it did, per region, for
  // the firmware update: Garry 09-22), and the certificate check also needed a
  // synced clock. Now scripts/sign_slicer.py signs the list with the same keys
  // as the firmware, and the transport no longer has to be trusted: a forged
  // list or forged files no longer match the signature. The URLs are built here,
  // never taken from the answer.
  String url = OTA_VERSION_URL;
  url = url.substring(0, url.lastIndexOf('/') + 1) + (lab ? "lib/lab-" : "lib/slicer-") + ver + ".sha256";
  String body, sig;
  const char *err = nullptr;
  int code = slicerFetchSmall(url, body, SLICER_MANIFEST_MAX);
  if (code < 0) err = "manifest unreachable";
  else if (code == SLICER_FETCH_TOO_BIG) err = "manifest too large";
  else if (code != 200) err = "manifest not found";
  else if (!body.length()) err = "bad manifest";
  if (!err) {
    code = slicerFetchSmall(url + ".sig", sig, SLICER_SIG_MAX);
    // A network failure must not read as "not signed": that one sends people
    // looking for a publishing mistake that is not there.
    if (code < 0) err = "manifest signature unreachable";
    else if (code == 404) err = "manifest is not signed";
    else if (code != 200 || !sig.length()) err = "bad manifest signature";
    else if (!slicerListSigOk(ver, body, sig, lab)) err = "manifest signature did not verify - refusing these files";
  }
  if (err) {
    slicerFailVer = failKey;
    slicerFailMsg = err;
    slicerFailAt = millis();
    sendApiError(502, err);
    return;
  }
  slicerFailAt = 0;

  slicerSumCount = 0;
  slicerSumVer = "";
  slicerSumLab = lab;
  int at = 0;
  while (at < (int)body.length() && slicerSumCount < SLICER_MAX_FILES) {
    int nl = body.indexOf('\n', at);
    String line = (nl < 0) ? body.substring(at) : body.substring(at, nl);
    at = (nl < 0) ? (int)body.length() : nl + 1;
    line.trim();
    if (line.length() < 67) continue;
    String name = line.substring(64);
    name.trim();
    if (!slicerNameOk(name) || libNameIsLab(name) != lab) continue;
    SlicerSum &e = slicerSums[slicerSumCount];
    bool ok = true;
    for (int i = 0; i < 32 && ok; i++) ok = slicerHexByte(line, i * 2, e.sha[i]);
    if (!ok) continue;
    strncpy(e.name, name.c_str(), sizeof(e.name) - 1);
    e.name[sizeof(e.name) - 1] = 0;
    e.onCard = SD.exists(("/lib/" + name).c_str());
    slicerSumCount++;
  }
  if (!slicerSumCount) {
    slicerFailVer = failKey;
    slicerFailMsg = "manifest empty";
    slicerFailAt = millis();
    sendApiError(502, "manifest empty");
    return;
  }
  slicerSumVer = ver;
  slicerSumAt = millis();
  if (!SD.exists("/lib")) SD.mkdir("/lib");
  // Senos versijos NEBETRINAMOS cia. Iki 08-22 taip ir buvo, ir tai reiske: kas
  // paprase naujesnes - iskart neteko veikiancios senos, o jei 3,6 MB kelione
  // nutruko (skirtukas, WiFi, pradetas spaudinys), kortelej nelikdavo NE VIENOS
  // versijos ir sliceris be interneto mirdavo. Dabar valymas vyksta tik tada, kai
  // naujas rinkinys jau pilnas - zr. handleApiLibSlicerUploadDone.
  slicerAnswerFiles(ver);
}

// POST /api/lib/slicer - one file of the set the check above authorised. The
// body goes straight to SD in chunks, so a 3.4 MB payload costs no heap.
static File     slicerUp;
static bool     slicerUpBad = false;
static bool     slicerUpSeen = false;
static uint32_t slicerUpLen = 0;
static int      slicerUpIdx = -1;
static String   slicerUpPath;
static mbedtls_sha256_context slicerUpSha;
static bool     slicerUpShaOn = false;
void handleApiLibSlicerUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();
  if (up.status == UPLOAD_FILE_START) {
    // Same gate as the three.js path: without it any LAN device could drop a JS
    // module that the dashboard then imports on its own origin (audit 08-12).
    // The list in RAM must be the module's that this address names, or the sums
    // of one module would open the other's door (the slicer can be switched off).
    const bool lab = libReqIsLab();
    slicerUpBad = printerBusy() || !sdCardReady() || (!lab && !slicerModuleOn) ||
                  lab != slicerSumLab ||
                  !webDashboardRuntimeEnabled() || !requestFromOwnUi();
    slicerUpLen = 0;
    slicerUpSeen = true;
    // Gynybiskai: zemiau yra du ankstyvi return'ai PRIES mbedtls_sha256_init,
    // tad zyme neturi ateiti is praeitos uzklausos (auditas 08-22).
    slicerUpShaOn = false;
    slicerUpIdx = slicerUpBad ? -1 : slicerSumIndex(up.filename);
    // No sum in RAM for this name means no check() ran, or it named something
    // else - either way there is nothing to verify these bytes against.
    if (slicerUpIdx < 0) { slicerUpBad = true; return; }
    slicerUpPath = "/lib/" + String(slicerSums[slicerUpIdx].name);
    if (!SD.exists("/lib")) SD.mkdir("/lib");
    SD.remove(slicerUpPath.c_str());
    slicerUp = SD.open(slicerUpPath.c_str(), FILE_WRITE);
    if (!slicerUp || slicerUp.size() != 0) { slicerUpBad = true; return; }  // FILE_WRITE = append
    mbedtls_sha256_init(&slicerUpSha);
    mbedtls_sha256_starts_ret(&slicerUpSha, 0);
    slicerUpShaOn = true;
  } else if (up.status == UPLOAD_FILE_WRITE) {
    if (slicerUpBad || !slicerUp) return;
    // gzip magic in the first chunk: wrong content is rejected before it costs
    // three megabytes of SD writes.
    if (slicerUpLen == 0 && up.currentSize >= 2 &&
        !(up.buf[0] == 0x1f && up.buf[1] == 0x8b)) { slicerUpBad = true; return; }
    slicerUpLen += up.currentSize;
    if (slicerUpLen > SLICER_FILE_MAX) { slicerUpBad = true; return; }
    if (slicerUpShaOn) mbedtls_sha256_update_ret(&slicerUpSha, up.buf, up.currentSize);
    if (slicerUp.write(up.buf, up.currentSize) != up.currentSize) slicerUpBad = true;
  } else if (up.status == UPLOAD_FILE_END || up.status == UPLOAD_FILE_ABORTED) {
    bool opened = (bool)slicerUp;
    if (slicerUpShaOn) {
      uint8_t got[32];
      mbedtls_sha256_finish_ret(&slicerUpSha, got);
      mbedtls_sha256_free(&slicerUpSha);
      slicerUpShaOn = false;
      if (up.status != UPLOAD_FILE_END || slicerUpIdx < 0 ||
          memcmp(got, slicerSums[slicerUpIdx].sha, 32) != 0) slicerUpBad = true;
    }
    if (slicerUp) slicerUp.close();
    // Remove only what we actually opened: a rejected upload mid-print must not
    // touch the shared SPI bus at all (audit 08-12).
    if (opened && (slicerUpBad || up.status == UPLOAD_FILE_ABORTED))
      SD.remove(slicerUpPath.c_str());
    else if (opened && slicerUpIdx >= 0) slicerSums[slicerUpIdx].onCard = true;
    // Nutrukus siuntimui WebServer atsako pats ir uzbaigimo funkcijos NEKVIECIA,
    // tad zymes liktu gulejusios iki kitos uzklausos, ir bekune POST butu gavusi
    // „upload rejected" vietoj „no file in request" (auditas 08-22).
    if (up.status == UPLOAD_FILE_ABORTED) { slicerUpSeen = false; slicerUpBad = false; }
  }
}
void handleApiLibSlicerUploadDone() {
  // Own gates: a POST with no multipart body never calls the upload callback at
  // all, so without these an unauthenticated request would reach SD mid-print
  // (audit 08-12).
  bool bad = slicerUpBad, seen = slicerUpSeen;
  uint32_t len = slicerUpLen;
  slicerUpBad = false; slicerUpSeen = false; slicerUpIdx = -1;
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  if (!seen) { sendApiError(400, "no file in request"); return; }
  if (bad) { sendApiError(400, "upload rejected - unknown file or checksum mismatch"); return; }
  // Rinkinys pilnas - dabar ir tik dabar senos versijos gali keliauti lauk.
  bool all = slicerSumCount > 0;
  for (uint8_t i = 0; i < slicerSumCount && all; i++) all = slicerSums[i].onCard;
  if (all) slicerPruneOld();
  sendApiOk("\"bytes\":" + String(len) + ",\"version\":\"" + slicerSumVer +
            "\",\"complete\":" + String(all ? "true" : "false"));
}

// GET /lib/<name> - the slicer (or lab) module out of the card. Stored gzipped, served
// under the plain name because the module asks for its satellites by relative
// name (new URL('./', import.meta.url)). A missing file answers 404 and the
// dashboard quietly falls back to gh-pages, exactly as it does today.
void handleLibSlicerFile() {
  if (rejectIfBusy()) return;                 // SD belongs to the print
  if (!sdCardReady()) { server.send(503, "text/plain", "sd unavailable"); return; }
  String name = server.pathArg(0);
  int q = name.indexOf('?');
  if (q >= 0) name = name.substring(0, q);
  if (!slicerNameOk(name + ".gz")) { server.send(404, "text/plain", "not cached"); return; }
  File f = SD.open(("/lib/" + name + ".gz").c_str());
  if (!f) { server.send(404, "text/plain", "not cached"); return; }
  server.sendHeader("Content-Encoding", "gzip");
  server.sendHeader("Cache-Control", "max-age=604800, immutable");
  server.setContentLength(f.size());
  // WebAssembly.instantiateStreaming refuses anything that is not this type.
  server.send(200, name.endsWith(".wasm") ? "application/wasm" : "application/javascript", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  // Closed peer: WiFiClient::write retries 10 x 1 s, and 3.4 MB is ~7000
  // chunks - without this check the UI would freeze for hours (audit 08-12).
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if ((int)client.write(buf, n) != n || !client.connected()) break;
  }
  f.close();
}

// ---- TinyMakerLab data (1.3) ----------------------------------------------
// The resin test wizard runs in the browser; the printer only keeps its answers
// and photos, so they outlive the browser and any device can open them. A dumb
// file store on purpose: one folder, two file types, nothing here knows what a
// resin test is - the wizard can change without a reflash.
//   GET  /api/lab/files            {"files":[{"name":"x.json","bytes":N}]} (.json only)
//                                  community.json (web/parts/community.js) is not a test: left out,
//                                  or the wizard would take a fresh card for one with tests deleted
//   GET  /api/lab/file?name=x.jpg  the file
//   POST /api/lab/file             multipart, the filename is the name; replaces
//   POST /api/lab/delete?name=x    delete one
// All idle-only: the card belongs to the print.
#define LAB_DIR      "/tmlab"
#define LAB_TMP      "/tmlab/up.tmp"    // not a name labNameOk() lets in
#define LAB_JSON_MAX 65536u
#define LAB_JPG_MAX  900000u
#define LAB_LIST_MAX 64

// [a-z0-9-]{1,48} + .json / .jpg - anything else never becomes a path.
static bool labNameOk(const String &n) {
  int ext = n.endsWith(".json") ? 5 : (n.endsWith(".jpg") ? 4 : 0);
  int stem = (int)n.length() - ext;
  if (!ext || stem < 1 || stem > 48) return false;
  for (int i = 0; i < stem; i++) {
    char c = n[i];
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-')) return false;
  }
  return true;
}

void handleApiLabFiles() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String out = "\"files\":[";
  out.reserve(LAB_LIST_MAX * 80);
  File dir = SD.open(LAB_DIR);
  // A browser drops its copy of a record the list no longer names, so a card
  // that could not be read must never look like an empty one.
  bool failed = !dir && SD.exists(LAB_DIR);
  uint8_t n = 0;
  while (dir && n < LAB_LIST_MAX) {
    File e = dir.openNextFile();
    if (!e) break;
    char nm[101];
    nm[0] = 0;
    e.getName(nm, sizeof(nm));
    bool isDir = e.isDirectory();
    uint32_t sz = e.size();
    e.close();
    String name(nm);
    if (isDir || !name.endsWith(".json") || name == "community.json" || !labNameOk(name)) continue;
    if (n++) out += ",";
    out += "{\"name\":\"" + name + "\",\"bytes\":" + String(sz) + "}";
  }
  if (dir) { failed = dir.getError(); dir.close(); }
  if (failed) { sendApiError(503, "sd card read failed"); return; }
  out += "]";
  sendApiOk(out);
}

void handleApiLabFile() {
  if (rejectIfBusy()) return;
  String name = server.arg("name");
  if (!labNameOk(name)) { sendApiError(400, "bad name"); return; }
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String path = String(LAB_DIR) + "/" + name;
  File f = SD.open(path.c_str());
  // There, but not readable, is not the same as gone: a browser writes its own copy over a file that is gone.
  if (!f && SD.exists(path.c_str())) { sendApiError(503, "sd card read failed"); return; }
  if (!f) { sendApiError(404, "not found"); return; }
  // The bytes came from a browser: never let another one guess a type for them.
  server.sendHeader("X-Content-Type-Options", "nosniff");
  server.sendHeader("Cache-Control", "no-store");
  server.setContentLength(f.size());
  server.send(200, name.endsWith(".jpg") ? "image/jpeg" : "application/json", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  while ((n = f.read(buf, sizeof(buf))) > 0) {
    if ((int)client.write(buf, n) != n || !client.connected()) break;
  }
  f.close();
}

static File     labUp;
static bool     labUpBad = false, labUpSeen = false;
static uint32_t labUpLen = 0, labUpMax = 0;
static String   labUpName;
void handleApiLabUploadData() {
  HTTPUpload &up = server.upload();
  evenLightTick();
  if (up.status == UPLOAD_FILE_START) {
    labUpSeen = true;
    labUpLen = 0;
    labUpName = up.filename;
    labUpMax = labUpName.endsWith(".jpg") ? LAB_JPG_MAX : LAB_JSON_MAX;
    labUpBad = printerBusy() || !labNameOk(labUpName) || !webDashboardRuntimeEnabled() ||
               !requestFromOwnUi() || !sdCardReady();
    if (labUpBad) return;
    if (!SD.exists(LAB_DIR)) SD.mkdir(LAB_DIR);
    // Written beside the old copy, which stays until this one is whole: the
    // answers of a week must survive a browser closed mid-upload.
    SD.remove(LAB_TMP);
    labUp = SD.open(LAB_TMP, FILE_WRITE);
    if (!labUp || labUp.size() != 0) labUpBad = true;
  } else if (up.status == UPLOAD_FILE_WRITE) {
    if (labUpBad || !labUp) return;
    labUpLen += up.currentSize;
    if (labUpLen > labUpMax) { labUpBad = true; return; }
    if (labUp.write(up.buf, up.currentSize) != up.currentSize) labUpBad = true;
  } else if (up.status == UPLOAD_FILE_END || up.status == UPLOAD_FILE_ABORTED) {
    bool opened = (bool)labUp;
    if (labUp && !labUp.close()) labUpBad = true;   // the size and the last block are written here
    const bool aborted = up.status == UPLOAD_FILE_ABORTED;
    if (opened && (labUpBad || !labUpLen || aborted)) {
      labUpBad = true;
      SD.remove(LAB_TMP);
      opened = false;
    }
    // After an abort WebServer never calls the Done handler, so the flags would
    // wait for the next, unrelated request.
    if (aborted) { labUpSeen = false; labUpBad = false; }
    if (!opened) return;
    String path = String(LAB_DIR) + "/" + labUpName;
    SD.remove(path.c_str());                    // SdFat rename refuses an existing name
    if (!SD.rename(LAB_TMP, path.c_str())) labUpBad = true;
  }
}

void handleApiLabUploadDone() {
  // Own gates: a POST without a file never reaches the callback above.
  bool bad = labUpBad, seen = labUpSeen;
  uint32_t len = labUpLen;
  labUpBad = false; labUpSeen = false;
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!seen) { sendApiError(400, "no file in request"); return; }
  if (bad) { sendApiError(400, "could not store the file - bad name, too big, or the card is full"); return; }
  sendApiOk("\"bytes\":" + String(len));
}

void handleApiLabDelete() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  String name = server.arg("name");
  if (!labNameOk(name)) { sendApiError(400, "bad name"); return; }
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  bool gone = SD.remove((String(LAB_DIR) + "/" + name).c_str());
  sendApiOk(String("\"deleted\":") + (gone ? "true" : "false"));
}

// GET /api/boot-anim/file?name=<slug> - stream an installed TMB1 animation for
// browser preview. Read-only, but still blocked while printing because SD is busy.
void handleApiBootAnimFile() {
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = sanitizeSlug(server.arg("name"));
  if (name.length() == 0 || !bootAnimExists(name)) { sendApiError(404, "animation not found"); return; }

  String path = String(BOOTANIM_DIR) + "/" + name + ".tmb";
  File f = SD.open(path.c_str());
  if (!f) { sendApiError(404, "animation not found"); return; }

  server.sendHeader("Cache-Control", "max-age=86400");
  server.setContentLength(f.size());
  server.send(200, "application/octet-stream", "");
  uint8_t buf[512];
  int n;
  WiFiClient client = server.client();
  while ((n = f.read(buf, sizeof(buf))) > 0) client.write(buf, n);
  f.close();
}

// POST /api/boot-anim/select  body: name=<slug|empty>  ("" = built-in Default)
void handleApiBootAnimSelect() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  String name = server.arg("name");
  name.trim();
  if (name.length() > 0 && !bootAnimShuffleSelected(name)) name = sanitizeSlug(name);
  if (bootAnimShuffleSelected(name)) {
    String names[2];
    if (listBootAnims(names, 2) < 2) { sendApiError(409, "shuffle needs at least two animations"); return; }
  }
  if (name.length() > 0 && !bootAnimShuffleSelected(name) && !bootAnimExists(name)) { sendApiError(404, "animation not found"); return; }
  bootAnimName = name;
  saveDeviceConfig();
  sendApiOk("\"selected\":\"" + jsonEscape(bootAnimName) + "\"");
}

// POST /api/boot-anim/delete  body: name=<slug>
void handleApiBootAnimDelete() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = server.arg("name");
  name.trim();
  name = sanitizeSlug(name);
  if (name.length() == 0 || !bootAnimExists(name)) { sendApiError(404, "animation not found"); return; }
  String path = String(BOOTANIM_DIR) + "/" + name + ".tmb";
  SD.remove(path.c_str());
  SD.remove(bootAnimMetadataPath(name).c_str());
  // Diegimas raso i <slug>.tmb.part ir sena atideda i <slug>.tmb.old; dinges
  // maitinimas viduryje palieka juos guleti. Saraso jie negadina (imami tik
  // .tmb), bet uzima vieta, tad trynimas issiveza ir juos.
  SD.remove((path + ".part").c_str());
  SD.remove((path + ".old").c_str());
  String names[2];
  if (bootAnimName == name || (bootAnimShuffleSelected(bootAnimName) && listBootAnims(names, 2) < 2)) {
    bootAnimName = "";
    saveDeviceConfig();
  }  // fall back to Default
  sdRev++;  // 0-28
  sendApiOk("");
}

// POST /api/boot-anim/preview  body: name=<slug> - plays the animation on the
// printer's screen right away (idle only, same frame budget as the boot play).
// The HTTP reply goes out BEFORE the playback: a full 10 s animation would
// otherwise time the browser call out while the loop is busy drawing.
void handleApiBootAnimPreview() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = server.arg("name");
  name.trim();
  if (name.length() == 0 || !bootAnimExists(name)) { sendApiError(404, "animation not found"); return; }
  sendApiOk("");
  uiWakeScreen();               // display may be blanked by the UI timeout
  playTmbByName(name);
  restoreIdleScreen();
}

// ---- UI restore + resin profiles (0.17 0-16) ------------------------------
// A print waiting to be resumed after a power cut is not "busy" yet, but its
// second half must come out with the same exposure as its first. Changing the
// recipe in that window would silently split one model into two settings.
// Tinklo darbas baigesi ir reikia atstatyti ekrana. Jei nebaigtas spaudinys dar
// laukia atsakymo, grazinam KLAUSIMA, o ne pagrindini meniu: kitaip klausimas
// dingtu is ekrano, veliavele liktu pakelta, ir visi nustatymu bei spausdinimo
// keliai atsakinetu „laukia spaudinys", kai atsakyti nebebutu kur (auditas 08-16).
void restoreIdleScreen() {
  // Tesimas jau pradedamas - siuo ciklu ekranas priklauso jam, nepiesiam nieko:
  // kitaip klausimas grizu ant jo, o paspaudimas butu nutildytas (audit 08-16).
  if (resumeStartPrint) return;
  // Ta pati salyga, kaip rejectIfResumePending: veliavele ARBA klausimas ekrane.
  // Aukscio atsisakymo saka grazina 427 jau nuleidusi veliavele - ir tas klausimas
  // taip pat neturi buti uzpiestas, nes tik jame liko „pakelti plokste".
  if (resumeBootPending || screen == 427) { screenResumePrompt(); return; }
  screen1();
}

bool rejectIfResumePending() {
  // screen 427 as well as the flag: a resume prompt reached through the SD
  // settings-restore path (426 -> finishRestorePromptBoot -> screenResumePrompt)
  // stands on screen without the boot flag ever being set.
  if (!resumeBootPending && screen != 427) return false;
  sendApiError(409, "a print is waiting to be resumed - finish or cancel it first");
  return true;
}

// Same shape as the boot-animation endpoints above: the printer keeps a folder
// of named profiles, one is active, and the dashboard stages a pick before
// applying it. Every route is behind rejectIfBusy() - swapping exposure values
// mid-print would change the running job.

// GET /api/resin-profile - the picker: built-ins, then the card, plus which one
// is active. One file read per profile (resinProfileInfo), and no sdCardReady()
// gate on purpose: without a card the built-ins are still perfectly usable,
// and an empty picker would look like a broken feature.
void handleApiResinProfileList() {
  if (rejectIfBusy()) return;
  String names[RESIN_MAX_PROFILES];
  int n = listResinProfiles(names, RESIN_MAX_PROFILES);
  String out = "{\"ok\":true,\"selected\":\"" + jsonEscape(resinProfileName) + "\",\"profiles\":[";
  // Sent in chunks: 40 profiles of ~480 B would need a 19 KB block, and a failed
  // String append is silent. The reserve is above the flush limit plus one profile.
  out.reserve(2560);
  server.setContentLength(CONTENT_LENGTH_UNKNOWN);
  server.send(200, "application/json", "");
  bool first = true;   // NOT the loop index: a skipped unreadable file would
                       // otherwise leave a stray comma and break the whole list
  for (int i = 0; i < n; i++) {
    ResinProfileInfo info;
    if (!resinProfileInfo(names[i], info)) continue;
    if (out.length() > 1400) {
      uint32_t t = millis();
      server.sendContent(out);
      out = "";
      // A phone gone from the WiFi: each further chunk would hold the loop for up to 30 s.
      if (millis() - t > 3000) { server.client().stop(); return; }
    }
    if (!first) out += ",";
    first = false;
    const ResinProfileValues &v = info.v;
    out += "{\"name\":\"" + jsonEscape(names[i]) + "\"";
    out += ",\"display\":\"" + jsonEscape(info.display) + "\"";
    out += ",\"layerHeight\":" + String(v.layerHeight, 2);
    out += ",\"builtin\":" + String(info.builtin ? "true" : "false");
    out += ",\"edited\":" + String(info.edited ? "true" : "false");
    // Separate from "edited": the badge means the numbers differ, this means
    // there is a file to delete. An overlay holding the factory values is not
    // an edit, but Reset still has to be able to remove it (audit 08-16).
    out += ",\"overlay\":" + String(info.hasFile ? "true" : "false");
    out += ",\"baseExposure\":" + String(v.baseExposure);
    out += ",\"regularExposure\":" + String(v.regularDs / 10.0f, 1);
    out += ",\"baseLayers\":" + String(v.baseLayers);
    out += ",\"transitionLayers\":" + String(v.transitionLayers);
    out += ",\"slowLiftDistance\":" + String(v.slowLiftDist);
    out += ",\"fastLiftDistance\":" + String(v.fastLiftDist);
    out += ",\"slowLiftFeedrate\":" + String(v.slowLiftFeed);
    out += ",\"fastLiftFeedrate\":" + String(v.fastLiftFeed);
    out += ",\"dropBackFeedrate\":" + String(v.dropBackFeed);
    out += ",\"greyThreshold\":" + String(v.greyThreshold);
    out += ",\"preExposureWait\":" + String(v.waitDs / 10.0f, 1);
    out += ",\"density\":" + String(v.density, 3);
    out += ",\"calFactor\":" + String(v.calFactor, 3);
    out += ",\"calFixedMl\":" + String(v.fixedMl, 2);
    out += ",\"calSamples\":" + String((v.calRawA > 0 ? 1 : 0) + (v.calRawB > 0 ? 1 : 0));
    if (info.meta.testedBy.length())
      out += ",\"testedBy\":\"" + jsonEscape(info.meta.testedBy) + "\"";
    if (info.meta.testedOn.length())
      out += ",\"testedOn\":\"" + jsonEscape(info.meta.testedOn) + "\"";
    if (info.meta.buyUrl.length())
      out += ",\"buyUrl\":\"" + jsonEscape(info.meta.buyUrl) + "\"";
    out += "}";
  }
  out += "]}";
  server.sendContent(out);
  server.sendContent("");   // end of the chunked body
}

// POST /api/resin-profile/select  body: name=<slug>
void handleApiResinProfileSelect() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  String name = sanitizeSlug(server.arg("name"), "");
  if (!resinProfileExists(name)) { sendApiError(404, "profile not found"); return; }
  if (!applyResinProfile(name)) { sendApiError(500, "could not read the profile"); return; }
  sdRev++;   // per-model times come from this profile - every list is now stale
             // (savePrintSettings bumps it too; a double step is harmless - the
             //  dashboard only compares the number with the one it last saw)
  tinymakerConnectScheduleBackup();   // as every other settings path does
  sendApiOk("\"selected\":\"" + jsonEscape(resinProfileName) + "\"");
}

// POST /api/resin-profile/save  body: name=<slug>&display=<label>[&mode=new]
// Writes the CURRENT settings into that profile.
// mode=new is "Save current as...": it refuses to land on a name that already
// exists, so a new profile can never silently overwrite Fast or somebody's own.
// mode=edit changes the numbers that were sent in an existing profile and keeps
// the rest of it: who tested it, the Buy link, its weighed prints.
void handleApiResinProfileSave() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = sanitizeSlug(server.arg("name"), "");
  if (name.length() == 0) { sendApiError(400, "name required"); return; }
  // Reserved for the firmware's own scratch files, which the picker does not
  // list: saving one would make an active profile nobody can see (seventh audit).
  if (name.startsWith("__")) { sendApiError(400, "that name is reserved"); return; }
  if (server.arg("mode") == "new" &&
      (resinBuiltinIndex(name) >= 0 || resinProfileFileExists(name))) {
    sendApiError(409, "a profile with that name already exists");
    return;
  }
  bool edit = server.arg("mode") == "edit";
  ResinProfileInfo old;
  if (edit) {
    if (!server.hasArg("base_exposure")) { sendApiError(400, "values required"); return; }
    if (resinBuiltinIndex(name) < 0 && !resinProfileFileExists(name)) { sendApiError(404, "profile not found"); return; }
    if (!resinProfileInfo(name, old)) { sendApiError(500, "could not read the profile"); return; }
  }
  String display = formString("display", "", 40);
  if (edit && display.length() == 0) display = old.display;
  bool ok;
  if (server.hasArg("base_exposure")) {
    // Values came with the request - this is the dashboard installing a library
    // profile it fetched itself. Clamped exactly like a hand-typed config, and
    // NOT applied: installing a profile should not change what is set right now.
    ResinProfileValues v;
    if (edit) v = old.v;
    else resinProfileFromCurrent(v);      // anything not sent keeps a sane value
    v.baseExposure = formLong("base_exposure", v.baseExposure, 5, 60);
    if (server.hasArg("regular_exposure")) {
      float rs = server.arg("regular_exposure").toFloat();
      if (rs > 0) v.regularDs = constrain((long)lroundf(rs * 10.0f), 10L, 300L);
    }
    v.baseLayers = formLong("base_layers", v.baseLayers, 1, 8);
    v.transitionLayers = formLong("transition_layers", v.transitionLayers, 0, 10);
    v.slowLiftDist = formLong("slow_lift_distance", v.slowLiftDist, 1, 3);
    v.fastLiftDist = formLong("fast_lift_distance", v.fastLiftDist, 1, 3);
    v.slowLiftFeed = formLong("slow_lift_feedrate", v.slowLiftFeed, 20, 50);
    v.fastLiftFeed = formLong("fast_lift_feedrate", v.fastLiftFeed, 20, 50);
    v.dropBackFeed = formLong("drop_back_feedrate", v.dropBackFeed, 20, 50);
    // A library file that predates these keys gets the defaults, not whatever
    // the active resin happens to use - they belong to the resin being installed.
    v.greyThreshold = formLong("grey_threshold", edit ? old.v.greyThreshold : RESIN_GREY_DEFAULT, 0, 255);
    v.waitDs = preExposureWaitFromForm(edit ? old.v.waitDs : RESIN_WAIT_DEFAULT);
    if (server.hasArg("density")) {
      float d = server.arg("density").toFloat();
      if (d >= 0.8f && d <= 2.0f) v.density = d;
    }
    if (server.hasArg("cal_factor")) {
      float c = server.arg("cal_factor").toFloat();
      v.calFactor = (c >= RESIN_CAL_MIN && c <= RESIN_CAL_MAX) ? c : 1.0f;
    }
    if (server.hasArg("cal_fixed_ml")) {
      float fx = server.arg("cal_fixed_ml").toFloat();
      v.fixedMl = (fx >= 0.0f && fx <= RESIN_FIXED_MAX) ? fx : 0.0f;
    }
    // A library profile brings no weighing of its own - and inheriting ours
    // would tie somebody else's numbers to our samples.
    if (!edit) v.calRawA = v.calGramsA = v.calRawB = v.calGramsB = -1;
    if (server.hasArg("layer_height")) {
      float lh = server.arg("layer_height").toFloat();
      if (lh > 0) v.layerHeight = lh < 0.075f ? 0.05f : 0.10f;
    }
    ResinProfileMeta meta;
    meta.testedBy = formString("tested_by", "", 40);
    meta.testedOn = formString("tested_on", "", 20);
    // Only our own catalogue may supply a link: anything else would let a page
    // the user visits plant an arbitrary URL into the printer's profile list.
    // Ta pati patikra kaip skaitant faila is korteles - viena vieta, kad abu
    // keliai nebegaletu issiskirti (saugumo auditas 08-17).
    String buy = formString("buy_url", "", 120);
    if (resinBuyUrlAllowed(buy)) meta.buyUrl = buy;
    // Through a temporary file: the writer deletes the file it is about to write,
    // and that may be the only copy. The temporary name carries the real one, so if
    // the power goes between the remove and the rename, the next listing puts it back
    // (listResinProfileFiles).
    const String tmp = RESIN_EDIT_TMP + name;
    String check;
    ok = writeResinProfileValues(tmp, display, v, edit ? old.meta : meta) &&
         resinProfileReadJson(tmp, check) && check.endsWith("}\n");   // a full card cuts it short
    if (ok) {
      SD.remove(resinProfilePath(name).c_str());
      ok = SD.rename(resinProfilePath(tmp).c_str(), resinProfilePath(name).c_str());
    } else SD.remove(resinProfilePath(tmp).c_str());
  } else {
    ok = writeResinProfile(name, display);
    if (ok) { resinProfileName = name; saveDeviceConfig(); }
  }
  if (!ok) { sendApiError(500, "could not write the profile"); return; }
  /* Reiksmiu saka SAMONINGAI netaiko - diegiant bibliotekos profili dabartiniai
     nustatymai keistis neturi. Bet jei rasoma ant AKTYVAUS profilio, tai jau ne
     diegimas: profilis IR yra dabartiniai nustatymai. Be sito printeris rodytu
     profili X (o resinProfileRev++ dar ir atnaujintu LCD uzrasa), o suktusi
     senais skaiciais - lygiai tas pats vardo ir reiksmiu prasilenkimas, kuri
     visa si sesija ir taiso. Resume sarga auksciau jau praeita, tad aukscio
     pakeitimas cia saugus (auditas 08-17). */
  if (server.hasArg("base_exposure") && name == resinProfileName)
    applyResinProfile(name);
  sdRev++;  // 0-28
  tinymakerConnectScheduleBackup();   // every settings path does this
  sendApiOk("\"selected\":\"" + jsonEscape(resinProfileName) + "\"");
}

// POST /api/resin-profile/delete  body: name=<slug>
// A built-in cannot be removed - deleting it drops the overlay and restores the
// factory values, which is what the dashboard shows as "Reset to factory".
void handleApiResinProfileDelete() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String name = sanitizeSlug(server.arg("name"), "");
  if (!resinProfileFileExists(name)) { sendApiError(404, "profile not found"); return; }
  if (!deleteResinProfile(name)) { sendApiError(500, "could not delete the profile"); return; }
  sdRev++;  // 0-28
  tinymakerConnectScheduleBackup();   // deleting the active one reloads settings
  sendApiOk("\"selected\":\"" + jsonEscape(resinProfileName) + "\"");
}

// POST /api/resin-profile/rename  body: name=<slug>&to=<slug>[&display=<label>]
//
// The name a human reads lives INSIDE the file ("name") and wins over the file
// name, so a plain SD.rename() renamed nothing anyone could see (V 08-17). This
// writes the label too, through a temporary file: writeResinProfileValues()
// starts by deleting the file it is about to write, so no path here may write
// straight over the only copy - a card hiccup would take the profile, and its
// weighed calibration, with it (third and fourth audit, 08-17).
void handleApiResinProfileRename() {
  if (rejectIfWebControlOff()) return;
  if (rejectIfBusy()) return;
  if (rejectIfResumePending()) return;
  if (!sdCardReady()) { sendApiError(503, "sd card unavailable"); return; }
  String from = sanitizeSlug(server.arg("name"), "");
  String to = sanitizeSlug(server.arg("to"), "");
  if (!resinProfileFileExists(from)) { sendApiError(404, "profile not found"); return; }
  if (resinBuiltinIndex(from) >= 0) { sendApiError(409, "a built-in profile cannot be renamed"); return; }
  if (to.length() == 0) { sendApiError(400, "new name required"); return; }
  // to == from is NOT an error: the slug drops capitals and punctuation, so
  // "sunlu tough" -> "SUNLU Tough Resin!" is the same slug and a different name.
  // Rejecting it refused the commonest rename there is (third audit, 08-17).
  if (to != from && (resinBuiltinIndex(to) >= 0 || resinProfileFileExists(to))) {
    sendApiError(409, "a profile with that name already exists");
    return;
  }
  ResinProfileInfo info;
  if (!resinProfileInfo(from, info)) { sendApiError(500, "could not read the profile"); return; }
  // No label from the caller: keep the one the file already carries. Falling
  // back to the slug would quietly flatten "SUNLU Toughness Resin" for anyone
  // following the documented name=&to= form.
  String label = formString("display", "", 40);
  if (label.length() == 0) label = info.display;
  // Through a temporary file, because writeResinProfileValues() deletes the file
  // it is about to write: renaming in place (to == from - a label-only change,
  // which is the commonest kind) would otherwise have the same hole this whole
  // rewrite was meant to close, and the 500 would be a lie (fourth audit, 08-17).
  // A leftover __rn_tmp after a card failure is visible and holds the data;
  // nothing is ever deleted before the new copy exists.
  const char *TMP = "__rn_tmp";
  // Names starting with __ are the firmware's own scratch space and are not
  // listed as profiles, so one must never become a destination: it would exist
  // on the card and show up nowhere (seventh audit, 08-17). `from` is refused
  // for a different reason - the swap would write over the file it is reading.
  if (to.startsWith("__")) { sendApiError(409, "that name is reserved"); return; }
  if (from.startsWith("__")) { sendApiError(409, "that profile cannot be renamed"); return; }
  SD.remove(resinProfilePath(TMP).c_str());   // stale one from an earlier failure
  if (!writeResinProfileValues(TMP, label, info.v, info.meta)) {
    sendApiError(500, "could not write the renamed profile");
    return;   // the original is untouched
  }
  SD.remove(resinProfilePath(to).c_str());    // to == from: the old copy goes here
  if (!SD.rename(resinProfilePath(TMP).c_str(), resinProfilePath(to).c_str())) {
    // The data is safe, but it is sitting under a name nothing lists - so move it
    // somewhere the user can actually see and re-save it (seventh audit, 08-17).
    if (SD.rename(resinProfilePath(TMP).c_str(), resinProfilePath("rn-recovered").c_str()))
      sendApiError(500, "could not rename - the profile is saved as rn-recovered");
    else
      sendApiError(500, "could not rename - the profile is on the card as __rn_tmp");
    return;
  }
  bool oldLeft = false;
  if (to != from && !SD.remove(resinProfilePath(from).c_str())) {
    DBGLN("rename: old profile file left behind");   // a copy, not a loss
    oldLeft = true;   // the dashboard says so rather than leaving two silently
  }
  if (resinProfileName == from) { resinProfileName = to; saveDeviceConfig(); }
  sdRev++;  // 0-28
  tinymakerConnectScheduleBackup();   // the stored profile name may have changed
  sendApiOk("\"name\":\"" + jsonEscape(to) + "\"" + (oldLeft ? ",\"oldLeft\":true" : ""));
}

// PWA icon bytes live in PwaIcon.ino, which the Arduino builder concatenates
// AFTER this file - forward-declare them for the /pwa-icon-192.png route.
extern const uint8_t PWA_ICON_192[];
extern const size_t PWA_ICON_192_LEN;

// ---- Why the last WiFi attempt failed -------------------------------------
// Until now every failure looked the same from the outside: the bar ran out and
// the screen said "WiFi: offline mode". A wrong password, a router out of reach
// and a router that simply will not have the ESP32 all ended on that one line,
// so remote support was guesswork (GitHub #118: a printer that joined a repeater
// but never the user's own router - neither he nor we could tell why).
//
// The chip does say why: a failed attempt ends in a STA_DISCONNECTED event
// carrying an esp_wifi reason code. Keep the last one and show it.
//
// Deliberately NOT exposed over HTTP: when this matters the printer is offline,
// so there is no API to ask. The screen is the only place it can be read.
volatile uint8_t wifiLastReason = 0;   // written from the WiFi event task

// Short label + the raw code. Kept to 20 characters so it fits the 160 px line
// at FreeSans8pt ("Reset WiFi settings?" is the width reference). The number
// stays even when the label is clear - a code is what makes a support answer
// possible when the user is on the other side of an issue thread.
String wifiReasonText() {
  uint8_t r = wifiLastReason;
  if (!r) return String("");
  const char *w;
  switch (r) {
    case WIFI_REASON_NO_AP_FOUND:            w = "AP not found";  break;
    case WIFI_REASON_AUTH_FAIL:              w = "Bad password";  break;
    case WIFI_REASON_AUTH_EXPIRE:            w = "Auth expired";  break;
    case WIFI_REASON_ASSOC_FAIL:             w = "Assoc refused"; break;
    // A wrong password does NOT come back as AUTH_FAIL on this chip - the
    // 4-way handshake simply never completes, so the honest esp_wifi answer is
    // a timeout (measured on hardware 08-29: a deliberately wrong key gave
    // 204, not 202). "Auth timeout" is true and useless; nobody reads it as
    // "check your password", which is the one thing it almost always means.
    // The question mark keeps it honest - 204 can also be a signal too weak to
    // finish the handshake.
    case WIFI_REASON_HANDSHAKE_TIMEOUT:      w = "Wrong pass?";   break;
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT: w = "Wrong pass?";   break;
    default:                                 w = "WiFi error";
  }
  return String(w) + " (" + String(r) + ")";
}

// ===================================================================================
// Several WiFi networks + the printer's own WiFi point (1.1, plan item WIFI-multi,
// also GitHub #71). The printer travels - shows, workshops, a phone hotspot - and
// one stored network meant setting WiFi up again after every move.
//
// - Up to WIFI_SAVED_MAX networks are remembered in NVS: every network the printer
//   joins (setup portal or boot) is added; when full, the least recently used goes.
// - Boot with one saved network: joined directly, as before (no scan, no delay).
//   With two or more: one scan (~2 s), then the most recently used one in range.
// - Hold UP at power-on: a menu - Auto / each saved network / Own WiFi / New
//   network. BACK or 30 s = Auto. Only this menu changes the mode.
// - Own WiFi: the printer becomes an access point ("TinyMaker-XXXX", a random
//   10-character password made once and kept), dashboard at 192.168.4.1. It stays on
//   across reboots until Auto (or a network) is picked in the menu: at a camp site
//   there is no router to fall back to, and a power cut must not lose the link.
// - Reset WiFi (menu) and BACK at power-on forget every network and the AP choice.
// Passwords never leave the printer: /api/wifi lists SSIDs only.
// ===================================================================================
// (WIFI_SAVED_MAX and the wifiSaved* / wifiAp* globals sit next to netPrefs at
// the top of this file: /api/wifi, defined earlier, reads them too.)

void wifiSavedLoad() {
  netPrefs.begin("tinymaker", true);
  for (int i = 0; i < WIFI_SAVED_MAX; i++) {
    char k[8];
    snprintf(k, sizeof(k), "w%ds", i); wifiSavedSsid[i] = netPrefs.getString(k, "");
    snprintf(k, sizeof(k), "w%dp", i); wifiSavedPass[i] = netPrefs.getString(k, "");
    snprintf(k, sizeof(k), "w%du", i); wifiSavedUsed[i] = netPrefs.getUInt(k, 0);
    if (!wifiSavedSsid[i].length()) wifiSavedUsed[i] = 0;
  }
  wifiApSticky = netPrefs.getBool("wifiAp", false);
  wifiApPass = netPrefs.getString("apPass", "");
  netPrefs.end();
}

void wifiSavedStore(int i) {
  char k[8];
  netPrefs.begin("tinymaker", false);
  snprintf(k, sizeof(k), "w%ds", i); netPrefs.putString(k, wifiSavedSsid[i]);
  snprintf(k, sizeof(k), "w%dp", i); netPrefs.putString(k, wifiSavedPass[i]);
  snprintf(k, sizeof(k), "w%du", i); netPrefs.putUInt(k, wifiSavedUsed[i]);
  netPrefs.end();
}

int wifiSavedCount() {
  int n = 0;
  for (int i = 0; i < WIFI_SAVED_MAX; i++) if (wifiSavedSsid[i].length()) n++;
  return n;
}

// Slot of the most recently used saved network, -1 if none.
int wifiSavedLatest() {
  int best = -1;
  for (int i = 0; i < WIFI_SAVED_MAX; i++)
    if (wifiSavedSsid[i].length() && (best < 0 || wifiSavedUsed[i] > wifiSavedUsed[best])) best = i;
  return best;
}

// Joined a network: keep it (same SSID = same slot, password refreshed) and mark
// it the most recent. Writes NVS only when something actually changed.
void wifiSavedRemember(const String &ssid, const String &pass) {
  if (!ssid.length()) return;
  uint32_t top = 0;
  for (int i = 0; i < WIFI_SAVED_MAX; i++) if (wifiSavedUsed[i] > top) top = wifiSavedUsed[i];
  int slot = -1;
  for (int i = 0; i < WIFI_SAVED_MAX; i++) if (wifiSavedSsid[i] == ssid) slot = i;
  if (slot >= 0 && wifiSavedPass[slot] == pass && wifiSavedUsed[slot] == top) return;
  if (slot < 0) for (int i = 0; i < WIFI_SAVED_MAX && slot < 0; i++) if (!wifiSavedSsid[i].length()) slot = i;
  if (slot < 0) {                       // full: replace the least recently used
    slot = 0;
    for (int i = 1; i < WIFI_SAVED_MAX; i++) if (wifiSavedUsed[i] < wifiSavedUsed[slot]) slot = i;
  }
  wifiSavedSsid[slot] = ssid;
  wifiSavedPass[slot] = pass;
  wifiSavedUsed[slot] = top + 1;
  wifiSavedStore(slot);
}

void wifiSavedForget(int i) {
  if (i < 0 || i >= WIFI_SAVED_MAX) return;
  wifiSavedSsid[i] = ""; wifiSavedPass[i] = ""; wifiSavedUsed[i] = 0;
  wifiSavedStore(i);
}

void wifiApSetSticky(bool on) {
  if (wifiApSticky == on) return;
  wifiApSticky = on;
  netPrefs.begin("tinymaker", false);
  netPrefs.putBool("wifiAp", on);
  netPrefs.end();
}

String wifiApSsid() {
  uint8_t mac[6];
  WiFi.macAddress(mac);
  char b[20];
  snprintf(b, sizeof(b), "TinyMaker-%02X%02X", mac[4], mac[5]);
  return String(b);
}

// Several saved networks: scan once and pick the most recently used one in range.
// -1 when none of them is around (the caller then tries the latest anyway - a
// hidden SSID does not show up in a scan).
int wifiPickInRange() {
  int n = WiFi.scanNetworks();
  int best = -1;
  for (int k = 0; k < n; k++) {
    String found = WiFi.SSID(k);
    for (int i = 0; i < WIFI_SAVED_MAX; i++)
      if (wifiSavedSsid[i].length() && wifiSavedSsid[i] == found &&
          (best < 0 || wifiSavedUsed[i] > wifiSavedUsed[best])) best = i;
  }
  WiFi.scanDelete();
  return best;
}

// Own WiFi: start the access point. The password is made once and kept, so a
// phone that joined last time joins again. 10 characters from an alphabet
// without look-alikes (no 0/O, 1/l/I) - it is typed from the printer screen.
void wifiStartAp() {
  if (wifiApPass.length() != 10) {
    static const char abc[] = "abcdefghijkmnpqrstuvwxyz23456789";
    char b[11];
    for (int i = 0; i < 10; i++) b[i] = abc[esp_random() % 32];
    b[10] = 0;
    wifiApPass = b;
    netPrefs.begin("tinymaker", false);
    netPrefs.putString("apPass", wifiApPass);
    netPrefs.end();
  }
  WiFi.mode(WIFI_AP);
  WiFi.softAP(wifiApSsid().c_str(), wifiApPass.c_str());
}

bool wifiApActive() {
  return (WiFi.getMode() & WIFI_MODE_AP) && wifiApSticky;
}

// The three lines a user needs to reach the dashboard in Own WiFi mode.
void wifiApInfoDraw(int y) {
  gfx2->setCursor(5, y);
  gfx2->print(wifiApSsid());
  gfx2->setCursor(5, y + 18);
  gfx2->print("Pass: ");
  gfx2->print(wifiApPass);
  gfx2->setCursor(5, y + 36);
  gfx2->print("Open ");
  gfx2->print(WiFi.softAPIP());
}

// Boot menu (UP held at power-on). Returns -1 Auto, 0..WIFI_SAVED_MAX-1 a saved
// network, 100 Own WiFi, 101 New network.
int wifiBootMenu() {
  int opt[WIFI_SAVED_MAX + 3];
  int n = 0;
  opt[n++] = -1;
  for (int i = 0; i < WIFI_SAVED_MAX; i++) if (wifiSavedSsid[i].length()) opt[n++] = i;
  opt[n++] = 100;
  opt[n++] = 101;
  int pos = wifiApSticky ? n - 2 : 0;   // open on the mode in use
  while (digitalRead(buttonUp) == LOW) delay(10);
  bool redraw = true;
  unsigned long t0 = millis();
  while (millis() - t0 < 30000UL) {
    if (redraw) {
      redraw = false;
      uiWakeScreen();
      gfx2->fillScreen(BLACK);
      gfx2->setFont(&FreeSans8pt7b);
      gfx2->setTextSize(1);
      gfx2->setTextColor(ORANGE);
      gfx2->setCursor(5, 15);
      gfx2->print("WiFi at start");
      gfx2->setTextColor(WHITE);
      gfx2->setCursor(5, 42);
      int o = opt[pos];
      if (o == -1) gfx2->print("Auto");
      else if (o == 100) gfx2->print("Own WiFi");
      else if (o == 101) gfx2->print("New network");
      else { gfx2->print(String(o + 1) + ": "); gfx2->print(wifiSavedSsid[o].substring(0, 14)); }
      gfx2->setTextColor(0x879F);
      gfx2->setCursor(5, 72);
      gfx2->print("Up/Down  OK = use");
    }
    if (digitalRead(buttonUp) == LOW || digitalRead(buttonDown) == LOW) {
      bool up = digitalRead(buttonUp) == LOW;
      pos = up ? (pos + n - 1) % n : (pos + 1) % n;
      redraw = true;
      t0 = millis();
      while (digitalRead(buttonUp) == LOW || digitalRead(buttonDown) == LOW) delay(10);
    }
    if (digitalRead(buttonBack) == LOW) { pos = 0; break; }
    if (digitalRead(buttonOK) == LOW) break;
    delay(10);
  }
  while (digitalRead(buttonOK) == LOW || digitalRead(buttonBack) == LOW) delay(10);
  return opt[pos];
}

void network_setup() {
  // Idempotent (0-33): the boot now brings the network up BEFORE the resume
  // prompt, and the prompt exits still call finishRestorePromptBoot, which
  // calls network_setup - the second call must be a no-op. This also makes
  // the "hold BACK at power-on = erase WiFi" check unreachable from a held
  // prompt button (belt to the button-drain suspenders).
  if (networkStarted) return;
  // Latched once per boot so the resume/restore prompt's SECOND network_setup()
  // (case 427 / finishRestorePromptBoot) is a no-op - including when WiFi is off,
  // where re-running would flash "WiFi disabled" + delay(1000) again mid-resume.
  // System -> Update (case 423) deliberately clears this to re-init with
  // temporary WiFi when WiFi was off at boot (0-35 / GitHub #38).
  networkStarted = true;
  if (!networkRuntimeEnabled()) {
    WiFi.mode(WIFI_OFF);
    netMessage("WiFi disabled", "");
    delay(1000);
    return;
  }

  // One-shot flag set by wifiDoReset() (menu: System -> WiFi Info -> OK)
  netPrefs.begin("tinymaker", false);
  bool forcePortal = netPrefs.getBool("forcePortal", false);
  if (forcePortal) netPrefs.putBool("forcePortal", false);
  netPrefs.end();

  // Emergency WiFi reset: hold BACK button while powering the printer on
  if (digitalRead(buttonBack) == LOW) {
    wifiEraseCredentials();
    forcePortal = true;
  }

  // WIFI-multi: saved networks + the AP choice. The first boot of this firmware
  // takes over the one network the older firmware kept in esp_wifi; after that
  // the list is the truth (a network forgotten in the dashboard stays forgotten).
  wifiSavedLoad();
  WiFi.mode(WIFI_STA);   // esp_wifi must be up to read its config
  netPrefs.begin("tinymaker", true);
  bool migrated = netPrefs.getBool("wlMig", false);
  netPrefs.end();
  if (!migrated) {
    wifi_config_t old = {};
    bool readOk = esp_wifi_get_config(WIFI_IF_STA, &old) == ESP_OK;
    // sta.ssid is 32 bytes and NOT terminated when the SSID is 32 chars long
    char ssid[33] = {0}, pass[65] = {0};
    memcpy(ssid, old.sta.ssid, 32);
    memcpy(pass, old.sta.password, 64);
    if (readOk && !forcePortal && ssid[0]) wifiSavedRemember(String(ssid), String(pass));
    netPrefs.begin("tinymaker", false);
    netPrefs.putBool("wlMig", true);
    netPrefs.end();
  }

  int wifiChoice = -1;                  // Auto
  if (digitalRead(buttonUp) == LOW) {
    wifiChoice = wifiBootMenu();
    wifiApSetSticky(wifiChoice == 100);
    if (wifiChoice == 101) forcePortal = true;
  }

  WiFiManager wm;

  // Listen before the first attempt - the reason code only exists if someone is
  // subscribed when that attempt fails. Covers both branches below: our own
  // 15 s connect AND the config portal, where WiFiManager does the connecting.
  // Once per boot: System -> Update clears networkStarted and re-runs this
  // function, and onEvent() appends rather than replaces.
  //
  // KEEP THIS A LAMBDA. A named handler would be the tidier read, but its
  // parameters are WiFi.h types, and PlatformIO auto-generates a prototype for
  // every named function, hoisting it above the first definition in the
  // concatenated .ino - which sits OUTSIDE the #if ENABLE_NETWORK guard, while
  // #include <WiFi.h> sits inside it. The ENABLE_NETWORK 0 build would then
  // stop compiling on a type it has never heard of. Anonymous functions get no
  // prototype (audit, 08-29).
  static bool reasonHooked = false;
  if (!reasonHooked) {
    WiFi.onEvent([](arduino_event_id_t event, arduino_event_info_t info) {
      if (event == ARDUINO_EVENT_WIFI_STA_CONNECTED) {
        wifiLastReason = 0;                // connected: the old reason is history
        return;
      }
      if (event != ARDUINO_EVENT_WIFI_STA_DISCONNECTED) return;
      uint8_t r = info.wifi_sta_disconnected.reason;
      // ASSOC_LEAVE (8) is us leaving, not a failure. The watchdog in
      // network_loop() nudges WiFi.reconnect() every 15 s while offline, and
      // that is esp_wifi_disconnect() + esp_wifi_connect() - so an unfiltered 8
      // would overwrite the real reason within seconds and the screen would
      // read "WiFi error (8)" nearly every time. WiFiManager and
      // wifiEraseCredentials() disconnect the same way before a fresh attempt.
      if (r == WIFI_REASON_ASSOC_LEAVE) return;
      wifiLastReason = r;
      DBG("WiFi disconnected, reason %u\n", (unsigned)r);
    });
    reasonHooked = true;
  }

  // esp_wifi must be initialized before reading its config
  WiFi.mode(WIFI_STA);

  // "Do we have credentials?" = the saved list (WIFI-multi). The older check
  // read the SSID straight from the esp_wifi config, because getWiFiIsSaved()
  // is not trustworthy right after a fresh full flash (v0.5 user report); the
  // list is filled from that same config once (wlMig above), so a fresh flash
  // still means "no credentials" -> setup portal.
  bool saved = wifiSavedCount() > 0 && !forcePortal;
  bool apMode = wifiApSticky && !forcePortal;

  if (apMode) {
    // Own WiFi: no router to join. Show what to join and where the dashboard is
    // until a button is pressed (max 30 s - V 12-10: 15 s was too short to find the
    // network on a phone and type the password) - WiFi Info shows it again later.
    wifiStartAp();
    uiWakeScreen();
    gfx2->fillScreen(BLACK);
    gfx2->setFont(&FreeSans8pt7b);
    gfx2->setTextSize(1);
    gfx2->setTextColor(ORANGE);
    gfx2->setCursor(5, 15);
    gfx2->print("Own WiFi - join:");
    gfx2->setTextColor(WHITE);
    wifiApInfoDraw(35);
    unsigned long t0 = millis();
    while (millis() - t0 < 30000UL &&
           digitalRead(buttonOK) == HIGH && digitalRead(buttonBack) == HIGH &&
           digitalRead(buttonUp) == HIGH && digitalRead(buttonDown) == HIGH) delay(20);
    while (digitalRead(buttonOK) == LOW || digitalRead(buttonBack) == LOW ||
           digitalRead(buttonUp) == LOW || digitalRead(buttonDown) == LOW) delay(10);
  } else if (saved) {
    // Saved networks: try to connect ourselves with a visible 15 s progress
    // bar. NO config portal on failure - the printer may simply be away from
    // its home network; boot into offline mode instead.
    WiFi.mode(WIFI_STA);
    int slot = wifiChoice;              // picked in the boot menu
    if (slot < 0 || slot >= WIFI_SAVED_MAX || !wifiSavedSsid[slot].length()) {
      slot = -1;
      if (wifiSavedCount() > 1) {
        netWifiBarsStart("WiFi: looking...");
        slot = wifiPickInRange();
      }
      if (slot < 0) slot = wifiSavedLatest();
    }
    WiFi.begin(wifiSavedSsid[slot].c_str(), wifiSavedPass[slot].c_str());
    netWifiBarsStart("WiFi connecting...");
    const int steps = 60; // 60 x 250 ms = 15 s
    for (int i = 0; i < steps && WiFi.status() != WL_CONNECTED; i++) {
      netWifiBarsPhase(1 + (i % 4), false);
      delay(250);
    }
  } else {
    // No credentials yet (first boot / after Reset WiFi): captive portal
    // in NON-blocking mode so we can draw the bar filling toward the
    // 120 s timeout while wm.process() serves the portal.
    // Branded to match the dashboard: dark theme + orange accent + project
    // logo/version and reference links (the phone is offline here, so the
    // URLs are for later - jot-down info, not navigation).
    wm.setDarkMode(true);
    wm.setCustomHeadElement(
      "<link rel='icon' href=\"data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
      "<rect x='8' y='40' width='48' height='9' rx='3' fill='%23e8720c'/>"
      "<rect x='14' y='27' width='36' height='9' rx='3' fill='%23e8720c' opacity='.75'/>"
      "<rect x='20' y='14' width='24' height='9' rx='3' fill='%23e8720c' opacity='.5'/>"
      "<path d='M22 6 A14 14 0 0 1 42 6' fill='none' stroke='%234da3ff' stroke-width='5' stroke-linecap='round'/>"
    // Green P badge: tells the PRINTER's pinned tab apart from the landing
    // page and the manual, which share the same base logo.
    "<circle cx='47' cy='46' r='16' fill='%232fbf4f'/>"
    "<text x='47' y='53' font-family='Arial' font-size='20' font-weight='bold' fill='white' text-anchor='middle'>P</text></svg>\">"
      "<style>button{background:#e8720c;border:0}button:hover,button:focus{background:#c95f06}"
      "a,a:visited{color:#4da3ff}</style>");
    wm.setCustomMenuHTML(
      "<div style='text-align:center;margin:6px 0 16px'>"
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' width='56' height='56'>"
      "<rect x='8' y='40' width='48' height='9' rx='3' fill='#e8720c'/>"
      "<rect x='14' y='27' width='36' height='9' rx='3' fill='#e8720c' opacity='.75'/>"
      "<rect x='20' y='14' width='24' height='9' rx='3' fill='#e8720c' opacity='.5'/>"
      "<path d='M22 6 A14 14 0 0 1 42 6' fill='none' stroke='#4da3ff' stroke-width='5' stroke-linecap='round'/></svg>"
      "<div style='font-size:15px;font-weight:600;margin-top:2px'>TinyMakerWifi"
#ifdef FIRMWARE_VERSION
      " v" FIRMWARE_VERSION
#endif
      "</div>"
      "<div style='font-size:12px;color:#888;line-height:1.6;margin-top:6px'>"
      "Pick your home WiFi below - the printer connects and shows its address.<br>"
      "Manual: slibbinas.github.io/TinyMakerWifi/manual<br>"
      "Project: tinymakerwifi.com &middot; Printer: tinymaker3d.com</div></div>");
    wm.setConfigPortalBlocking(false);
    wm.startConfigPortal("TinyMaker-Setup");
    netProgressStart("WiFi setup - join AP:", "TinyMaker-Setup");
    const int totalSec = 120;
    unsigned long t0 = millis();
    int lastSec = -1;
    while (WiFi.status() != WL_CONNECTED) {
      wm.process();
      int sec = (int)((millis() - t0) / 1000);
      if (sec != lastSec) {
        lastSec = sec;
        netProgressBar(sec, totalSec);
      }
      if (sec >= totalSec) break;
      delay(10);
    }
    wm.stopConfigPortal();
  }

  // Boot-time connect failed (router still coming up after a power cut, AP out
  // of range for a moment). This is NOT a dead end: the watchdog in
  // network_loop() keeps nudging WiFi.reconnect() every 15 s and the link
  // usually comes back on its own.
  //
  // So we must NOT return here. Everything below - the reconnect flags, the
  // HTTP routes and server.begin() - has to be in place BEFORE that happens,
  // or the printer rejoins the network as a mute node: badge green, WiFi up,
  // and every request refused because the server was never started. That is
  // exactly what bit feedback #24 (Simon, 0.16.2): two printers back on WiFi,
  // both unreachable from PrusaSlicer, and re-plugging only repeated the same
  // 15 s miss. The one escape hatch was System -> Update, which clears
  // networkStarted and re-runs this function.
  //
  // Only mDNS is deferred: MDNS.begin() needs an interface with an address.
  // The watchdog already re-announces it the moment the link returns.
  bool bootOnline = (WiFi.status() == WL_CONNECTED);
  if (bootOnline) wifiSavedRemember(WiFi.SSID(), WiFi.psk());   // portal or boot: keep it
  if (!bootOnline && !apMode) {
    String why = wifiReasonText();     // #118: say WHY, not just that it failed
    netMessage("WiFi: offline mode", why.c_str());
    delay(why.length() ? 2500 : 1200); // a code needs longer than a blank line
  }

  // Modem sleep (the default) delays the first request after an idle spell by
  // seconds and drops the multicast packets mDNS lives on - tinymaker.local
  // would die minutes after boot. Mains-powered device: keep the radio awake.
  WiFi.setSleep(false);

  // Rejoin on our own when the AP drops us. The core's background reconnect
  // runs in the WiFi task (not the print loop, so it never touches a curing
  // layer), and persistent(true) keeps the stored credentials so a drop never
  // sends the user back to WiFi setup (reported: connection drops mid-use, only
  // recovered by re-entering the password). The idle watchdog in network_loop()
  // is the backup nudge + mDNS re-announce.
  WiFi.setAutoReconnect(true);
  WiFi.persistent(true);

  if (bootOnline || apMode) {
    MDNS.begin("tinymaker");   // http://tinymaker.local (on the AP too, best effort -
    mdnsAnnounced = true;      // phones often skip mDNS there, so the screen shows the IP)
  }                            // offline boot: the network_loop watchdog
                               // announces it the moment the link returns

  // OctoPrint-style API for PrusaSlicer "Send to printer".
  // NOTE: SL1-derived profiles make PrusaSlicer use its SL1Host client,
  // which REQUIRES the version "text" to start with "Prusa SLA" -
  // otherwise Test fails with "Could not connect to Prusa SLA".
  server.on("/api/version", HTTP_GET, []() {
    server.send(200, "application/json",
      "{\"api\":\"0.1\",\"server\":\"1.5.0\",\"text\":\"Prusa SLA (TinyMaker)\"}");
  });
  server.on("/api/status", HTTP_GET, handleApiStatus);
  server.on("/api/screen", HTTP_GET, handleApiScreen);   // API-screen: UI text mirror
  server.on("/api/wifi", HTTP_GET, handleApiWifiGet);     // WIFI-multi: saved networks
  server.on("/api/wifi/forget", HTTP_POST, handleApiWifiForget);
  server.on("/api/files", HTTP_GET, handleApiFiles);
  server.on("/api/files/model", HTTP_GET, handleApiFileModel);
  // PWA: manifest + home-screen icon (bytes in PwaIcon.ino, declared below)
  server.on("/manifest.json", HTTP_GET, []() {
    server.sendHeader("Cache-Control", "max-age=86400");
    server.send(200, "application/manifest+json", PSTR(
      "{\"name\":\"TinyMaker\",\"short_name\":\"TinyMaker\",\"start_url\":\"/\",\"scope\":\"/\","
      "\"display\":\"standalone\",\"background_color\":\"#1c1c1e\",\"theme_color\":\"#1c1c1e\","
      "\"icons\":[{\"src\":\"/pwa-icon-192.png\",\"sizes\":\"192x192\",\"type\":\"image/png\",\"purpose\":\"any\"}]}"));
  });
  server.on("/pwa-icon-192.png", HTTP_GET, []() {
    server.sendHeader("Cache-Control", "max-age=86400");
    server.send_P(200, "image/png", (const char *)PWA_ICON_192, PWA_ICON_192_LEN);
  });
  server.on("/api/files/model/metadata", HTTP_POST, handleApiFileModelMetadata);
  server.on("/api/files/model/preview", HTTP_GET, handleApiFileModelPreview);
  server.on("/api/files/model/preview", HTTP_POST, finishPreviewUpload, handlePreviewUploadData);
  server.on("/api/files/layer", HTTP_GET, handleApiFileLayer);
  server.on("/api/live/slices", HTTP_GET, handleApiLiveSlices);   // P-live 3D stack
  server.on("/api/files/delete", HTTP_POST, handleApiFileDelete);
  server.on("/api/trash/restore", HTTP_POST, handleApiTrashRestore);
  server.on("/api/trash/empty", HTTP_POST, handleApiTrashEmpty);
  server.on("/api/config", HTTP_GET, handleApiConfigGet);
  server.on("/api/config", HTTP_POST, handleApiConfigSave);
  server.on("/api/config/defaults", HTTP_POST, handleApiConfigDefaults);
  server.on("/api/config/mqtt/defaults", HTTP_POST, handleApiConfigMqttDefaults);
  server.on("/api/config/connect/defaults", HTTP_POST, handleApiConfigConnectDefaults);
  server.on("/api/config/backup", HTTP_GET, handleApiConfigBackupGet);
  server.on("/api/config/backup/sd", HTTP_POST, handleApiConfigBackupSd);
  server.on("/api/config/restore", HTTP_POST, handleApiConfigRestore);
  server.on("/api/config/restore/sd", HTTP_POST, handleApiConfigRestoreSd);
  server.on("/api/config/dry-run", HTTP_POST, handleApiConfigDryRun);
  server.on("/api/connect/test", HTTP_POST, handleApiConnectTest);
  server.on("/api/connect/register", HTTP_POST, handleApiConnectRegister);
  server.on("/api/connect/recovery-code", HTTP_GET, handleApiConnectRecoveryCode);
  server.on("/api/connect/backup", HTTP_GET, handleApiConnectBackup);
  server.on("/api/connect/backup", HTTP_POST, handleApiConnectBackup);
  server.on("/api/connect/restore", HTTP_POST, handleApiConnectRestore);
  server.on("/api/telegram/test", HTTP_POST, handleApiTelegramTest);
  server.on("/api/whatsapp/test", HTTP_POST, handleApiWhatsAppTest);
  server.on("/api/discord/test", HTTP_POST, handleApiDiscordTest);
  server.on("/api/print/start", HTTP_POST, handleApiPrintStart);
  server.on("/api/vat/refilled", HTTP_POST, handleApiVatRefilled);
  server.on("/api/evenlight", HTTP_GET, handleApiEvenLight);
  server.on("/api/evenlight", HTTP_POST, handleApiEvenLightSet);
  server.on("/api/thanks/seen", HTTP_POST, handleApiThanksSeen);   // 1.0.0 K8
  server.on("/api/vat/weight", HTTP_POST, handleApiVatWeight);   // 0.17 0-16
  server.on("/api/resin/calibrate", HTTP_POST, handleApiResinCalibrate);   // R-cal 0.17
  server.on("/api/update", HTTP_GET, handleApiUpdateGet);
  server.on("/api/update/install", HTTP_POST, handleApiUpdateInstall);
  server.on("/api/print/pause", HTTP_POST, handleApiPrintPause);
  server.on("/api/print/resume", HTTP_POST, handleApiPrintResume);
  server.on("/api/print/stop", HTTP_POST, handleApiPrintStop);
  // 0-33: remote answers to the boot resume prompt (valid while it shows)
  server.on("/api/resume/accept",  HTTP_POST, []() { handleApiResume('R'); });
  server.on("/api/resume/lift",    HTTP_POST, []() { handleApiResume('L'); });
  server.on("/api/resume/discard", HTTP_POST, []() { handleApiResume('D'); });
  server.on("/api/boot-anim", HTTP_GET, handleApiBootAnimList);
  server.on("/api/boot-anim/file", HTTP_GET, handleApiBootAnimFile);
  server.on("/lib/three.js", HTTP_GET, handleLibThree);
  server.on("/api/links", HTTP_GET, handleApiLinks);   // optional /links.json from SD
  server.on("/api/files/model/slices", HTTP_GET, handleApiModelSlicesGet);
  server.on("/api/files/model/slices", HTTP_POST, handleApiModelSlicesUploadDone,
            handleApiModelSlicesUploadData);
  server.on("/api/lib/three", HTTP_POST, handleLibThreeUploadDone, handleLibThreeUploadData);
  // 0.17 SL-mod: slicerio rinkinys kortelej. `/lib/three.js` registruotas AUKSCIAU -
  // WebServer eina per handlerius eiles tvarka, tad jis pasiima savo kelia pirmas.
  server.on(UriBraces("/lib/{}"), HTTP_GET, handleLibSlicerFile);
  server.on("/api/lib/slicer", HTTP_GET, handleApiLibSlicerStatus);
  server.on("/api/lib/slicer/check", HTTP_POST, handleApiLibSlicerCheck);
  server.on("/api/lib/slicer", HTTP_POST, handleApiLibSlicerUploadDone, handleApiLibSlicerUploadData);
  // TinyMakerLab: the module through the same handlers, its data beside it.
  server.on("/api/lib/lab", HTTP_GET, handleApiLibSlicerStatus);
  server.on("/api/lib/lab/check", HTTP_POST, handleApiLibSlicerCheck);
  server.on("/api/lib/lab", HTTP_POST, handleApiLibSlicerUploadDone, handleApiLibSlicerUploadData);
  server.on("/api/lab/files", HTTP_GET, handleApiLabFiles);
  server.on("/api/lab/file", HTTP_GET, handleApiLabFile);
  server.on("/api/lab/file", HTTP_POST, handleApiLabUploadDone, handleApiLabUploadData);
  server.on("/api/lab/delete", HTTP_POST, handleApiLabDelete);
  server.on("/api/boot-anim/select", HTTP_POST, handleApiBootAnimSelect);
  server.on("/api/boot-anim/delete", HTTP_POST, handleApiBootAnimDelete);
  server.on("/api/boot-anim/preview", HTTP_POST, handleApiBootAnimPreview);
  server.on("/api/boot-anim/install", HTTP_POST, handleApiBootAnimInstall);
  server.on("/api/resin-profile", HTTP_GET, handleApiResinProfileList);          // 0.17 0-16
  server.on("/api/resin-profile/select", HTTP_POST, handleApiResinProfileSelect);
  server.on("/api/resin-profile/save", HTTP_POST, handleApiResinProfileSave);
  server.on("/api/resin-profile/delete", HTTP_POST, handleApiResinProfileDelete);
  server.on("/api/resin-profile/rename", HTTP_POST, handleApiResinProfileRename);
  server.on("/api/files/local", HTTP_POST, finishUpload, handleUploadData);

  // Plain endpoint for curl / UVtools testing:
  //   curl -F "file=@model.zip" http://tinymaker.local/upload
  server.on("/upload", HTTP_POST, finishUpload, handleUploadData);

#if ENABLE_CRASH_TEST
  // Dev only: force a StoreProhibited panic to verify the coredump + breadcrumb
  // pipeline end to end. Gated by ENABLE_CRASH_TEST (0 in every release).
  server.on("/api/debug/crashtest", HTTP_POST, []() {
    server.send(200, "text/plain", "crashing");
    delay(50);
    volatile int *p = (volatile int *)0;
    *p = 42;   // null store -> panic -> coredump written -> reboot
  });
#endif

  // Browser dashboard: http://tinymaker.local/
  server.on("/", HTTP_GET, handleRootPage);

  // Web firmware update (users): http://tinymaker.local/update
  server.on("/update", HTTP_GET, handleUpdatePage);
  server.on("/update", HTTP_POST, handleUpdateFinish, handleUpdateUpload);

  // Needed for the dashboard's ETag revalidation (WebServer only stores
  // request headers that were registered up front).
  // Origin/Host + X-TinyMaker - #95 CSRF patikra (zr. requestFromOwnUi).
  static const char *collectKeys[] = {"If-None-Match", "X-TinyMaker", "Origin", "Host"};
  server.collectHeaders(collectKeys, 4);

  server.begin();

  // Developer OTA: PlatformIO 'espota' uploads over WiFi (env:tinymaker-ota).
  // No password by default (home LAN); add ArduinoOTA.setPassword("...")
  // + upload_flags = --auth=... in platformio.ini if the network is shared.
  ArduinoOTA.setHostname("tinymaker");
  ArduinoOTA.onStart([]() { otaConfirmNow(); netProgressStart("PlatformIO OTA...", ""); });
  ArduinoOTA.onProgress([](unsigned int done, unsigned int total) {
    netProgressBar(done, total);
  });
  ArduinoOTA.onEnd([]() { netMessage("OTA OK", "Restarting..."); });
  ArduinoOTA.onError([](ota_error_t e) {
    netMessage("OTA FAILED", "");
    delay(1200);
    restoreIdleScreen();
  });
  ArduinoOTA.begin();

  // Background SNTP sync (UTC, non-blocking). The dashboard computes the
  // print-ETA in the browser's own timezone, so nothing here depends on
  // this succeeding - it seeds on-device time for future features.
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");

  // Only when the link is actually up: green bars or an IP would otherwise be
  // a lie told right after the "WiFi: offline mode" notice (the bars would go
  // green with no connection, the portal branch would print "IP: 0.0.0.0").
  if (bootOnline) {
    if (saved) {
      // Routine boot: the bars just turn green - the separate "WiFi connected"
      // screen (and its 1.5 s of delays) is gone, the main screen's badge
      // carries the state from here.
      netWifiBarsPhase(4, true);
      delay(400);
    } else {
      // First-time setup via the portal: the portal page promises the printer
      // "shows its address", and this is the one moment the user needs it.
      String ip = "IP: " + WiFi.localIP().toString();
      netMessage("WiFi connected", ip.c_str());
      delay(1800);
    }
  }
  statsPingMaybe();
  crashPingMaybe();
  // 0.17: a power loss interrupted a print -> one push so a user who is away
  // knows to resume (screen prompt + dashboard Resume already exist locally).
  // Blocking send, but we are at the idle boot resume prompt - safe, like the
  // other notifications at their idle exit points.
  if (powerRestoreNotifyPending) {
    powerRestoreNotifyPending = false;                 // once per boot
    if (WiFi.status() == WL_CONNECTED) tgNotifyPowerRestored();
  }
  otaBootCheckMaybePrompt();
  if (screen == 424) return;
}

// ===================================================================================
// Loop hook - call as the FIRST line of loop()
// Wrapper so the main .ino never touches the 'server' global directly:
// globals defined in later .ino tabs are NOT visible earlier in the
// combined compilation unit (functions are - prototypes are auto-generated).
// ===================================================================================
// HTTP only - safe inside the exposure wait loop: full network_loop() also
// runs MQTT and the Connect sync, whose timeouts can hold the caller for
// seconds, and during an exposure that caller is also the button poll.
void network_service_http() {
  if (!networkRuntimeEnabled()) return;
  server.handleClient();
}

// Deferred-SD-job HTTP servicing (1-32/1-33): called from the delete/unpack
// inner loops so other browsers keep getting status answers during a long SD
// job. Gated on sdJobRunning - the flag is set only in loop()-context callers
// (sdJobRun, the printer's own menu delete/import), never inside an HTTP
// handler, where nested handleClient would corrupt the pending response.
// While it runs, printerBusy() is true (sdJobKind set), so every SD-touching
// endpoint answers its usual 409 instead of racing the job.
void sdJobService() {
  if (!sdJobRunning) return;
  static unsigned long svcAt = 0;
  if (millis() - svcAt < 200) return;
  svcAt = millis();
  network_service_http();
}

// Executes a queued web delete/import. Called ONLY from the idle loop() -
// never from service windows mid-print or the motor/pause loops - so a job
// can't interleave with printing or manual moves. The job still blocks the
// printer UI like the old in-handler version did (by design - the SD must
// not be shared), but HTTP stays answered via sdJobService above.
void sdJobRun() {
  if (sdJobKind.length() == 0 || sdJobRunning) return;
  uiWakeScreen();   // web-started work must be visible on the printer
  sdJobRunning = true;
  sdJobDone = sdJobTotal = 0;   // SD-prog: a fresh job starts with no count yet
  if (sdJobKind == "empty") {
    // SD-trash: the real delete, one trash entry at a time. The root is scanned
    // afresh for each - removing entries while walking it would skip some. The
    // bar counts the files of the entry being deleted - the same screen the
    // printer-menu delete shows (without it the LCD looks frozen).
    // An entry that will not go (a read-only file, a tree deeper than sdDeleteTree
    // goes) is stepped over, not retried: it must not keep the rest in the trash.
    String name;
    bool isDir = false;
    int removed = 0, failed = 0;
    while (removed + failed < 200 && sdTrashNth(failed, name, isDir)) {
      String path = "/" + name;
      netProgressStart("Emptying trash:", sdTrashOriginal(name).c_str());
      bool ok = isDir ? deleteModelFolder(path.c_str(), true) : SD.remove(path.c_str());
      if (ok) removed++; else failed++;
      sdJobService();
    }
    if (removed || failed) sdRev++;  // 0-28 (a half-deleted entry changed too)
    DBG("SD job empty trash: %d removed, %d left\n", removed, failed);
  } else if (sdJobKind == "delete") {
    // Full-card fallback of /api/files/delete (see deleteSdItem).
    String path = "/" + sdJobName;
    netProgressStart("Deleting:", sdJobName.c_str());
    bool ok = deleteModelFolder(path.c_str(), true);
    sdRev++;  // 0-28 - a half-deleted folder changed the card too
    DBG("SD job delete %s: %s\n", sdJobName.c_str(), ok ? "ok" : "FAILED");
  } else if (sdJobKind == "import") {
    ModelImportResult result;
    String error;
    bool ok = importZipModel(sdJobZipPath.c_str(), sdJobName, sdJobImportOptions,
                             result, error);
    SD.remove(sdJobZipPath.c_str());  // free SD space, keep browser list clean
    if (ok) {
      sdRev++;  // 0-28: every dashboard refreshes its list and names the model
      netMessage("Model ready:", result.finalName.c_str());
      if (slicedIsFlat(result.summary.slicedLayerHeightMm)) {
        delay(1500);
        netMessage("Not sliced at 0.05mm!", "Prints may be flat");
      }
    } else {
      DBGLN("SD job import FAILED");
      sdImportFails++; sdImportFailName = sdJobName;   // the dashboards say so too
      netMessage("Import FAILED", sdJobName.c_str());
    }
    delay(1500);
  }
  sdJobRunning = false;
  sdJobKind = ""; sdJobName = ""; sdJobZipPath = "";
  sdJobDone = sdJobTotal = 0;   // SD-prog: stale numbers would outlive the job
  restoreIdleScreen();   // the progress screen overwrote whatever was shown
}

void network_loop() {
  if (!networkRuntimeEnabled()) return;
  server.handleClient();   // dashboard stays viewable with Web control off
                           // (actions are 403'd - see rejectIfWebControlOff)
  // Dev espota OTA is answered only while the printer is on the Update screen
  // (same safety gate as the web /update flasher).
  if (otaMenuOpen()) ArduinoOTA.handle();
  mqtt_loop();
  tinymakerConnectLoop();
  gatewayLoop();           // remote status beat - idle only; the print path
                           // has its own tick at a safe point in the layer cycle

  // Live refresh of the WiFi info screen (312): redraw values every 2 s
  // while the screen is open. 'screen' global is defined in the main .ino
  // (earlier in the combined compilation unit), so it is visible here.
  static unsigned long wifiInfoTs = 0;
  if (screen == 312 && millis() - wifiInfoTs > 2000) {
    wifiInfoTs = millis();
    wifiInfoValues();
  }

  // Refresh the main-menu WiFi badge every 5 s (connection may drop/return
  // while the printer sits in the menu)
  static unsigned long badgeTs = 0;
  if (!uiBlanked && (screen == 1 || screen == 2 || screen == 3 || screen == 4) && millis() - badgeTs > 5000) {
    badgeTs = millis();
    drawWifiBadge();
  }

  // WiFi reconnect watchdog. Lives ONLY here in network_loop(), which the
  // exposure path never calls (turn_on_LED services network_service_http()
  // only), so it can never touch a curing layer. setAutoReconnect() already
  // rejoins in the background; this is the belt-and-suspenders nudge for when
  // the core gives up, and it re-announces mDNS - tinymaker.local dies across a
  // reconnect - once the link is back. Non-blocking: reconnect() just kicks the
  // WiFi task.
  //
  // CORRECTION (09-13): this used to claim network_loop() is not reached during
  // a print. It is. Motor.ino:200 and Motor.ino:310 call it every 300 ms through
  // every lift and every lower, and network_service_window(160) calls it between
  // layers. The watchdog above is safe anyway - reconnect() only kicks the WiFi
  // task and returns - but the old sentence was load-bearing in the wrong
  // direction: it reads as a licence to put blocking network work here, which
  // would land squarely inside a curing layer. Anything added below must assume
  // it CAN run mid-print, and gate on printerBusy() if that matters.
  static unsigned long wifiWatchTs = 0;
  // Seeded from the boot result: a printer that booted offline still owes an
  // mDNS announcement, even if the link returns before this watchdog's first
  // tick (otherwise tinymaker.local would stay dead until the next drop).
  static bool wifiWasDown = !mdnsAnnounced;
  if (millis() - wifiWatchTs > 15000 && !wifiApActive()) {   // Own WiFi: nothing to rejoin
    wifiWatchTs = millis();
    if (WiFi.status() != WL_CONNECTED) {
      wifiWasDown = true;
      WiFi.reconnect();
    } else if (wifiWasDown) {
      wifiWasDown = false;
      if (mdnsAnnounced) MDNS.end();   // nothing to tear down after an
      MDNS.begin("tinymaker");         // offline boot - it was never begun
      mdnsAnnounced = true;
    }
  }
}

void network_service_window(uint16_t durationMs) {
  unsigned long until = millis() + durationMs;
  do {
    network_loop();
    delay(1);
  } while ((long)(until - millis()) > 0);
}

// ===================================================================================
// WiFi Info screen (312) - opened from Settings list item 12
// and Reset WiFi confirmation (3121)
// ===================================================================================

// Redrawable middle part: signal + IP (called on open and every 2 s)
void wifiInfoValues() {
  // Own WiFi: the screen's job is to say what to join and where to go. The
  // three lines take the whole screen (FW line included) - no live values, and
  // the 2 s refresh must not wipe them.
  if (wifiApActive()) return;
  gfx2->fillRect(0, 20, 160, 40, BLACK);
  gfx2->setFont(&FreeSans8pt7b);
  gfx2->setTextColor(WHITE);
  gfx2->setTextSize(1);
  gfx2->setCursor(5, 35);
  if (WiFi.status() == WL_CONNECTED) {
    long r = WiFi.RSSI();
    gfx2->print("Sig: ");
    gfx2->print(r);
    gfx2->print(" dBm ");
    gfx2->print(r > -60 ? "(Good)" : (r > -75 ? "(OK)" : "(Weak)"));
    // No strength bars here: the dBm + word already say it, and the bars
    // collided with the "(Good)" text (user finding, 0.14.3). The main-menu
    // badge keeps its bars.
    gfx2->setCursor(5, 55);
    gfx2->print("IP: ");
    gfx2->print(WiFi.localIP());
  } else {
    gfx2->print("Not connected");
    // The boot message is gone in seconds; this screen is where the user can
    // come back and read the reason - and quote it in a support thread.
    String why = wifiReasonText();
    if (why.length()) {
      gfx2->setCursor(5, 55);
      gfx2->print(why);
    }
  }
}

// Full screen draw; sets screen = 312.
// Buttons on 312 (handled in main loop switches):
//   Back -> back to Settings list (item 12), OK -> Reset WiFi confirmation
void screenWifiInfo() {
  gfx2->fillScreen(BLACK);
  gfx2->setFont(&FreeSans8pt7b);
  gfx2->setTextColor(ORANGE);   // orange title, matching About / Update
  gfx2->setTextSize(1);
  gfx2->setCursor(5, 15);
  if (wifiApActive()) {
    gfx2->print("Own WiFi - join:");
    gfx2->setTextColor(WHITE);
    wifiApInfoDraw(35);
    screen = 312;
    return;
  }
  if (WiFi.status() == WL_CONNECTED) {
    gfx2->print("WiFi: ");
    gfx2->print(WiFi.SSID());
  } else {
    gfx2->print("WiFi: Offline");
  }
  wifiInfoValues();   // resets color to WHITE for the values below
  gfx2->setCursor(5, 74);
  gfx2->print("FW ");
#ifdef FIRMWARE_VERSION
  gfx2->print(FIRMWARE_VERSION);
#else
  gfx2->print("?");
#endif
  screen = 312;
}

// Confirmation screen; sets screen = 3121.
// Buttons on 3121: OK -> wifiDoReset(), Back -> screenWifiInfo()
void screenWifiResetConfirm() {
  gfx2->fillScreen(BLACK);
  gfx2->setFont(&FreeSans8pt7b);
  gfx2->setTextColor(WHITE);
  gfx2->setTextSize(1);
  gfx2->setCursor(5, 25);
  gfx2->print("Reset WiFi settings?");
  gfx2->setCursor(5, 55);
  gfx2->print("OK=Yes  Back=No");
  screen = 3121;
}

// Robust credential erase. NOTE (verified on hardware): WiFiManager's
// resetSettings() alone is UNRELIABLE on Arduino core 2.0.x - the NVS
// entry sometimes survives and getWiFiIsSaved() stays true after reboot.
void wifiEraseCredentials() {
  WiFi.mode(WIFI_STA);
  WiFi.persistent(true);
  WiFi.disconnect(true, true);  // wifioff = true, eraseap = true
  WiFi.persistent(false);
  delay(100);
  esp_wifi_restore();           // second hammer: restore driver defaults in NVS
  // WIFI-multi: "reset WiFi" means every saved network and the Own WiFi choice.
  wifiSavedLoad();
  for (int i = 0; i < WIFI_SAVED_MAX; i++) if (wifiSavedSsid[i].length()) wifiSavedForget(i);
  wifiApSetSticky(false);
}

// Erase stored credentials and reboot -> captive portal on next boot
void wifiDoReset() {
  netMessage("WiFi reset...", "Restarting");
  wifiEraseCredentials();
  // Belt and braces: one-shot flag forces the config portal on next boot
  // even if the NVS erase above misbehaved
  netPrefs.begin("tinymaker", false);
  netPrefs.putBool("forcePortal", true);
  netPrefs.end();
  delay(400);
  tmRestart();
}

#endif // ENABLE_NETWORK
