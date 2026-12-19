/**
 * Import.ino - ZIP / SL1 -> printable model conversion.
 *
 * Moved out of Network.ino so it works in ENABLE_NETWORK=0 builds too:
 * the pipeline only needs SD + unzipLIB, no WiFi. Used by both the network
 * upload (Network.ino finishUpload) and the on-device "import from SD"
 * flow (OK on a .sl1/.zip entry in the Print list).
 */

#include <unzipLIB.h>      // bitbank2 (include is unconditional on purpose)
#include <new>              // std::nothrow - the core builds with -fno-exceptions,
                           // so a plain `new` would abort instead of returning null

// Separate File handle for the unzipper - do NOT reuse the global
// 'myfile' from PNG.ino (it belongs to the PNGdec callbacks).
File zipSrcFile;

// ===================================================================================
// unzipLIB <-> SdFat callbacks
// ===================================================================================
// unzOpen() does not check what zipOpen returned: after a NULL it still seeks and
// reads, then closes. So a ZIP that would not open rebooted the printer (crash
// telemetry 12-07, zipSeek on a null File). The callbacks answer "no data" for a
// null handle instead, and openZIP returns its error. Guarded here rather than
// before each openZIP: one place covers every caller, and there is no gap between
// a check and the library's own open.
void *zipOpen(const char *filename, int32_t *size) {
  zipSrcFile = SD.open(filename);
  if (!zipSrcFile) return NULL;
  *size = zipSrcFile.size();
  return (void *)&zipSrcFile;
}

void zipClose(void *p) {
  ZIPFILE *pzf = (ZIPFILE *)p;
  File *f = (File *)pzf->fHandle;
  if (f) f->close();
}

int32_t zipRead(void *p, uint8_t *buffer, int32_t length) {
  ZIPFILE *pzf = (ZIPFILE *)p;
  File *f = (File *)pzf->fHandle;
  if (!f) return 0;
  return f->read(buffer, length);
}

int32_t zipSeek(void *p, int32_t position, int iType) {
  ZIPFILE *pzf = (ZIPFILE *)p;
  File *f = (File *)pzf->fHandle;
  if (!f) return -1;
  if (iType == SEEK_SET)      f->seek(position);
  else if (iType == SEEK_CUR) f->seek(f->position() + position);
  else                        f->seek(f->size() + position); // SEEK_END
  return f->position();
}

// ===================================================================================
// Helpers
// ===================================================================================

// Extract layer number from a zip entry name, or -1 if not a layer PNG.
// Accepts "17.png", "Benchy00016.png", "slice/12.png". Rejects thumbnails
// and non-png entries. Number = trailing digits right before ".png".
int layerIndexFromEntry(const char *entryName) {
  String n = String(entryName);
  n.toLowerCase();
  if (n.indexOf("thumbnail") >= 0) return -1;
  if (!n.endsWith(".png")) return -1;
  int slash = n.lastIndexOf('/');
  String base = n.substring(slash + 1, n.length() - 4); // strip dir + ".png"
  int i = base.length() - 1;
  if (i < 0 || !isDigit(base[i])) return -1;
  while (i > 0 && isDigit(base[i - 1])) i--;
  return base.substring(i).toInt();
}

// Card-root folders the firmware owns. A model never takes one of these names:
// an upload called "resin.sl1" used to replace /resin and wipe every resin
// profile with its weighed calibration ("lib" took the slicer module the same
// way). FAT ignores case, so the comparison does too (security audit 09-17).
static bool reservedRootName(const String &name) {
  String l = name;
  l.toLowerCase();
  return l == "lib" || l == "tmlab" || l == "resin" || l == "bootanim";
}

// Make a safe SD folder name from an archive filename (no extension).
// Folder name buffer in the stock firmware is 101 chars; keep well under.
String safeModelName(String fn) {
  int slash = max(fn.lastIndexOf('/'), fn.lastIndexOf('\\'));
  if (slash >= 0) fn = fn.substring(slash + 1);
  int dot = fn.lastIndexOf('.');
  if (dot > 0) fn = fn.substring(0, dot);
  String out = "";
  for (unsigned int i = 0; i < fn.length() && out.length() < 40; i++) {
    char c = fn[i];
    if (isAlphaNumeric(c) || c == '-' || c == '_') out += c;
  }
  if (out.length() == 0) out = "Model";
  if (reservedRootName(out)) out += "-model";
  return out;
}

bool deleteModelFolder(const char *path, bool showProgress);

bool sdPathExists(const String &path, bool *isDir = NULL) {
  File entry = SD.open(path.c_str());
  if (!entry) return false;
  if (isDir) *isDir = entry.isDirectory();
  entry.close();
  return true;
}

uint32_t sdFileSize(const String &path) {
  File f = SD.open(path.c_str());
  if (!f) return 0;
  uint32_t s = f.size();
  f.close();
  return s;
}

bool modelSummaryFromSourceLayers(int sourceLayers, ModelSummary &summary) {
  if (sourceLayers <= 0 || sourceLayers > MAX_LAYER_FILES) return false;

  get_motor_updown_time();
  summary.sourceLayers = sourceLayers;
  summary.printLayers = sourceLayers;
  if (Layer_Height < 0.09) {
    summary.heightMm = sourceLayers * 0.05;
  }
  if (Layer_Height > 0.06) {
    summary.printLayers = sourceLayers / 2;
    summary.heightMm = 0.1 * summary.printLayers;
  }

  long exposureLayers = summary.printLayers - Base_Layer;
  if (exposureLayers < 0) exposureLayers = 0;
  long movementLayers = summary.printLayers - 1;
  if (movementLayers < 0) movementLayers = 0;
  summary.estimatedSecs = (Base_Layer * Base_Exposure) +
                          (exposureLayers * Regular_Exposure / 10) +   // 0.17 0-3: ds -> s
                          (summary.printLayers * preExposureWaitDs / 10) +
                          (uint32_t)(motor_updown_time * movementLayers);
  return true;
}

bool importModelPngExists(const String &name, int index) {
  String path = "/" + name + "/" + String(index) + ".png";
  File entry = SD.open(path.c_str());
  bool exists = (bool)entry;
  if (entry) entry.close();
  return exists;
}

int countImportModelSourceLayers(const String &name) {
  int count = 0;
  while (count + 100 <= MAX_LAYER_FILES && importModelPngExists(name, count + 100)) count += 100;
  while (count + 1 <= MAX_LAYER_FILES && importModelPngExists(name, count + 1)) count++;
  return count;
}

// Read a numeric INI value ("key = value") from a null-terminated text buffer.
// Returns 0 if the key is absent. Matches the key only as a whole token (start
// of buffer or after whitespace/newline, then optional spaces, then '='), so
// "layerHeight" is not matched inside a longer key. Modeled on backupNum().
float iniReadNumber(const char *text, const char *key) {
  size_t keyLen = strlen(key);
  const char *p = text;
  while ((p = strstr(p, key)) != NULL) {
    bool startOk = (p == text) || p[-1] == '\n' || p[-1] == '\r' ||
                   p[-1] == ' ' || p[-1] == '\t';
    const char *q = p + keyLen;
    while (*q == ' ' || *q == '\t') q++;
    if (startOk && *q == '=') return (float)atof(q + 1);  // atof skips spaces, stops at newline
    p += keyLen;  // not a whole-token match; keep searching
  }
  return 0.0f;
}

bool scanZipModel(const char *zipPath, ModelSummary &summary) {
  char entry[256];
  UNZIP *zip = new (std::nothrow) UNZIP();
  if (!zip) return false;

  int minN = 0x7FFFFFFF, total = 0;
  float slicedLH = 0.0f;
  if (zip->openZIP(zipPath, zipOpen, zipClose, zipRead, zipSeek) != UNZ_OK) {
    delete zip;
    return false;
  }
  zip->gotoFirstFile();
  do {
    zip->getFileInfo(NULL, entry, sizeof(entry), NULL, 0, NULL, 0);
    int n = layerIndexFromEntry(entry);
    if (n >= 0) {
      total++;
      if (n < minN) minN = n;
    } else if (slicedLH == 0.0f) {
      // The SL1/ZIP config.ini carries the sliced layerHeight. Read it once,
      // bounded, into a stack buffer (config.ini is small); parse one key.
      String en = String(entry);
      en.toLowerCase();
      if (en.endsWith("config.ini") && zip->openCurrentFile() == UNZ_OK) {
        // The whole file, in windows - not just its first kilobyte. A
        // PrusaSlicer profile has outgrown 1 KB and layerHeight now sits past
        // that mark: the old single read never reached it and left 0, so the
        // model arrived with no layer height and the dashboard fell back to its
        // default 0.1 mm - the bust came out half as tall as it is (V 08-20).
        // The overlap carries a key landing on a window boundary into the next.
        char cfg[513];
        const int OVER = 48;
        int keep = 0, rc;
        while ((rc = zip->readCurrentFile((uint8_t *)cfg + keep,
                                          (int)sizeof(cfg) - 1 - keep)) > 0) {
          int have = keep + rc;
          cfg[have] = '\0';
          float v = iniReadNumber(cfg, "layerHeight");
          if (v > 0.0f) { slicedLH = v; break; }
          keep = have > OVER ? OVER : have;
          memmove(cfg, cfg + have - keep, keep);
        }
        zip->closeCurrentFile();
      }
    }
  } while (zip->gotoNextFile() == UNZ_OK);
  zip->closeZIP();
  delete zip;

  if (!modelSummaryFromSourceLayers(total, summary)) return false;
  summary.sizeBytes = sdFileSize(String(zipPath));
  summary.slicedLayerHeightMm = slicedLH;
  return true;
}

String uniqueModelName(const String &baseName) {
  String base = safeModelName(baseName);
  String candidate = base;
  for (int i = 2; i < 1000; i++) {
    bool isDir = false;
    if (!sdPathExists("/" + candidate, &isDir)) return candidate;
    candidate = base + "-" + String(i);
  }
  return base + "-" + String(millis());
}

String modelMetaJsonEscape(String s) {
  String out;
  out.reserve(s.length() + 8);
  for (unsigned int i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '\\' || c == '"') {
      out += '\\';
      out += c;
    } else if (c == '\n') {
      out += "\\n";
    } else if (c == '\r') {
      out += "\\r";
    } else {
      out += c;
    }
  }
  return out;
}

bool writeModelMetadataFile(const String &destDir, const String &name,
                            const ModelSummary &summary,
                            const ModelImportOptions &options) {
  String path = destDir + "/model.json";
  SD.remove(path.c_str());
  File f = SD.open(path.c_str(), FILE_WRITE);
  if (!f) return false;

  String source = options.source.length() ? options.source : "unknown";
  f.print("{\n");
  f.print("  \"format_version\": 1,\n");
  f.print("  \"name\": \"");
  f.print(modelMetaJsonEscape(name));
  f.print("\",\n");
  f.print("  \"source\": \"");
  f.print(modelMetaJsonEscape(source));
  f.print("\",\n");
  f.print("  \"source_layers\": ");
  f.print(summary.sourceLayers);
  f.print(",\n");
  f.print("  \"layers\": ");
  f.print(summary.sourceLayers);
  f.print(",\n");
  f.print("  \"height_mm\": ");
  f.print(String(summary.heightMm, 2));
  f.print(",\n");
  f.print("  \"estimated_seconds\": ");
  f.print(summary.estimatedSecs);
  f.print(",\n");
  f.print("  \"archive_size_bytes\": ");
  f.print(summary.sizeBytes);
  // What the model actually occupies on the card, as opposed to the archive it
  // arrived in. Absent for models imported before 0.17.
  if (summary.folderBytes > 0) {
    f.print(",\n  \"folder_bytes\": ");
    f.print(summary.folderBytes);
  }
  if (summary.slicedLayerHeightMm > 0) {
    f.print(",\n  \"sliced_layer_height_mm\": ");
    f.print(String(summary.slicedLayerHeightMm, 3));
  }
  // Arrival order (dashboard sorts on this) and, when the clock is real, the
  // wall time. Absent on models imported before 0.17 and on the metadata this
  // file writes for an OLD model - a backfill must not look like an arrival.
  if (options.importSeq > 0) {
    f.print(",\n  \"import_seq\": ");
    f.print(options.importSeq);
  }
  if (options.createdEpoch > 0) {
    f.print(",\n  \"created_epoch\": ");
    f.print(options.createdEpoch);
  }
  if (options.resinKnown) {
    f.print(",\n  \"resin_ml\": ");
    f.print(String(options.resinMl, 2));
  }
  if (options.connectPublicId.length()) {
    f.print(",\n  \"connect_public_id\": \"");
    f.print(modelMetaJsonEscape(options.connectPublicId));
    f.print("\"");
  }
  if (options.connectUrl.length()) {
    f.print(",\n  \"connect_url\": \"");
    f.print(modelMetaJsonEscape(options.connectUrl));
    f.print("\"");
  }
  if (options.originalCredits.length()) {
    f.print(",\n  \"original_credits\": \"");
    f.print(modelMetaJsonEscape(options.originalCredits));
    f.print("\"");
  }
  if (options.licenseName.length()) {
    f.print(",\n  \"license\": \"");
    f.print(modelMetaJsonEscape(options.licenseName));
    f.print("\"");
  }
  f.print("\n}\n");
  f.close();
  return true;
}

bool replaceJsonBoolField(String &json, const char *key, bool value) {
  String needle = "\"";
  needle += key;
  needle += "\":";
  int start = json.indexOf(needle);
  String repl = needle + (value ? "true" : "false");
  if (start < 0) {
    int end = json.lastIndexOf('}');
    if (end < 0) return false;
    json = json.substring(0, end) + ",\n  " + repl + "\n}";
    return true;
  }
  int valStart = start + needle.length();
  int valEnd = valStart;
  while (valEnd < (int)json.length() && isAlpha(json[valEnd])) valEnd++;
  json = json.substring(0, start) + repl + json.substring(valEnd);
  return true;
}

bool replaceJsonNumberField(String &json, const char *key, const String &value) {
  String needle = "\"";
  needle += key;
  needle += "\":";
  int start = json.indexOf(needle);
  String repl = needle + " " + value;
  if (start < 0) {
    int end = json.lastIndexOf('}');
    if (end < 0) return false;
    json = json.substring(0, end) + ",\n  " + repl + "\n}";
    return true;
  }
  int valStart = start + needle.length();
  while (valStart < (int)json.length() && json[valStart] == ' ') valStart++;
  int valEnd = valStart;
  while (valEnd < (int)json.length() &&
         (isDigit(json[valEnd]) || json[valEnd] == '.' || json[valEnd] == '-')) {
    valEnd++;
  }
  json = json.substring(0, start) + repl + json.substring(valEnd);
  return true;
}

bool replaceJsonStringField(String &json, const char *key, const String &value) {
  String needle = "\"";
  needle += key;
  needle += "\":";
  String repl = needle + " \"" + modelMetaJsonEscape(value) + "\"";
  int start = json.indexOf(needle);
  if (start < 0) {
    int end = json.lastIndexOf('}');
    if (end < 0) return false;
    json = json.substring(0, end) + ",\n  " + repl + "\n}";
    return true;
  }

  int valStart = start + needle.length();
  while (valStart < (int)json.length() && json[valStart] == ' ') valStart++;
  if (valStart >= (int)json.length() || json[valStart] != '"') return false;

  int valEnd = valStart + 1;
  bool escape = false;
  while (valEnd < (int)json.length()) {
    char c = json[valEnd++];
    if (escape) escape = false;
    else if (c == '\\') escape = true;
    else if (c == '"') break;
  }
  json = json.substring(0, start) + repl + json.substring(valEnd);
  return true;
}

// Reads the number as written, zero and negative included. readJsonNumberField()
// below is the model.json flavour, where 0 means "no value" - resin profiles need
// the plain reader, because 0.00 is a legitimate plate-film offset (0.17 0-16).
bool readJsonNumberAny(const String &json, const char *key, double &value) {
  String needle = "\"";
  needle += key;
  needle += "\":";
  int start = json.indexOf(needle);
  if (start < 0) return false;

  int valStart = start + needle.length();
  while (valStart < (int)json.length() && json[valStart] == ' ') valStart++;
  int valEnd = valStart;
  while (valEnd < (int)json.length() &&
         (isDigit(json[valEnd]) || json[valEnd] == '.' || json[valEnd] == '-')) {
    valEnd++;
  }
  if (valEnd <= valStart) return false;
  value = json.substring(valStart, valEnd).toDouble();
  return true;
}

bool readJsonNumberField(const String &json, const char *key, double &value) {
  return readJsonNumberAny(json, key, value) && value > 0;
}

bool readJsonStringField(const String &json, const char *key, String &value) {
  String needle = "\"";
  needle += key;
  needle += "\":";
  int start = json.indexOf(needle);
  if (start < 0) return false;

  int valStart = start + needle.length();
  while (valStart < (int)json.length() && json[valStart] == ' ') valStart++;
  if (valStart >= (int)json.length() || json[valStart] != '"') return false;

  value = "";
  bool escape = false;
  for (int i = valStart + 1; i < (int)json.length(); i++) {
    char c = json[i];
    if (escape) {
      value += c;
      escape = false;
    } else if (c == '\\') {
      escape = true;
    } else if (c == '"') {
      return value.length() > 0;
    } else {
      value += c;
    }
  }
  return false;
}

bool readModelMetadataJson(const String &name, String &json) {
  String path = "/" + name + "/model.json";
  File f = SD.open(path.c_str());
  if (!f) return false;
  json = "";
  uint32_t sz = f.size();
  json.reserve((sz < 4096 ? sz : 4095) + 1);
  while (f.available() && json.length() < 4096) json += (char)f.read();
  f.close();
  return json.length() > 0 && json.length() < 4096;
}

bool writeModelMetadataJson(const String &name, const String &json) {
  String path = "/" + name + "/model.json";
  SD.remove(path.c_str());
  File out = SD.open(path.c_str(), FILE_WRITE);
  if (!out) return false;
  out.print(json);
  out.close();
  return true;
}

// ===================================================================================
// Import order: the number that puts the newest model on top of the dashboard list
// ===================================================================================
//
// A counter, not a timestamp. The FAT date is useless (no dateTimeCallback is
// registered, so SdFat stamps 2000-01-01 on everything), and a clock is worse
// than useless here: a printer that never sees the internet never syncs NTP, and
// a date that is always zero would quietly turn "newest first" back into A-Z for
// the one person who cannot tell why (V, 08-19). The counter needs neither.
//
// Lives in its own NVS key, written only on import (a handful of writes a day),
// like saveVatRemaining() and unlike the settings blob.

// The card can outlive the counter: a full USB reflash wipes NVS while the models
// stay. Starting from 1 again would file every new model UNDER the old ones, so
// the first import after a wipe reads the numbers already on the card. One pass,
// once, inside an import that is already unpacking thousands of layers.
uint32_t scanMaxImportSeqOnCard() {
  uint32_t maxSeq = 0;
  File dir = SD.open("/");
  if (!dir) return 0;
  File entry;
  int looked = 0;
  while ((entry = dir.openNextFile())) {
    if (++looked > 256) { entry.close(); break; }   // bounded: every entry counts
    bool isDir = entry.isDirectory();
    char rawName[101];
    bool named = entry.getName(rawName, sizeof(rawName));
    entry.close();
    if (!named || !isDir || rawName[0] == '.') continue;
    // The dashboard is polled every 2 s and this walk opens up to a hundred small
    // files - without this the status line freezes mid-import for no visible
    // reason. Same call the unpack loop already makes - including its guard:
    // sdJobService() lives inside Network.ino's #if, so an unguarded call here
    // fails to link the ENABLE_NETWORK 0 build.
    #if ENABLE_NETWORK
    sdJobService();
    #endif
    String json;
    if (!readModelMetadataJson(String(rawName), json)) continue;
    double v = 0;
    if (readJsonNumberField(json, "import_seq", v) && v > 0 && v < 4294967295.0) {
      uint32_t s = (uint32_t)v;
      if (s > maxSeq) maxSeq = s;
    }
  }
  dir.close();
  return maxSeq;
}

uint32_t nextImportSeq() {
  sysPrefs.begin("tinymaker", true);
  uint32_t seq = sysPrefs.getULong("impSeq", 0);
  sysPrefs.end();
  /* Skenuojama su UZDARYTA NVS rankena: pases metu (iki 128 model.json) jokia
     kita vieta negaletu jos atsidaryti - `begin()` antram kvietimui grazina
     `false` ir tyliai atiduoda gamyklines reiksmes, o svetimas `end()` uzdarytu
     musiskę. Siandien ten niekas neisiterpia, bet lango palikti nera uz ka. */
  if (seq == 0) seq = scanMaxImportSeqOnCard();   // fresh NVS, card may not be fresh
  seq++;
  sysPrefs.begin("tinymaker", false);
  sysPrefs.putULong("impSeq", seq);
  sysPrefs.end();
  return seq;
}

bool getModelMetadataSourceLayers(const String &name, int &layers) {
  String json;
  if (!readModelMetadataJson(name, json)) return false;
  double v = 0;
  if (!readJsonNumberField(json, "source_layers", v) || v < 1) return false;
  layers = (int)v;
  return true;
}

// Create model.json for a pre-metadata model so the next details open reads
// the layer count instead of re-scanning the folder (a 1000+ layer directory
// costs seconds per scan on SdFat).
void backfillModelMetadataLayers(const String &name, int sourceLayers) {
  if (sourceLayers < 1) return;
  String json;
  if (readModelMetadataJson(name, json)) return;  // already has metadata
  ModelSummary summary;
  if (!modelSummaryFromSourceLayers(sourceLayers, summary)) return;
  ModelImportOptions createOptions;
  createOptions.source = "unknown";
  writeModelMetadataFile("/" + name, name, summary, createOptions);
}

// Add up one model folder. O(layers) for a SINGLE model, which is fine on
// demand - doing it for every row of the file list is what made that list slow.
// Used to fill in models imported before folder_bytes existed.
uint32_t sdFolderBytes(const String &name) {
  File dir = SD.open(("/" + name).c_str());
  if (!dir) return 0;
  uint32_t total = 0;
  File e;
  while ((e = dir.openNextFile())) {
    if (!e.isDirectory()) total += (uint32_t)e.size();
    e.close();
  }
  dir.close();
  return total;
}

bool setModelMetadataFolderBytes(const String &name, uint32_t bytes) {
  String json;
  if (!readModelMetadataJson(name, json)) return false;
  if (!replaceJsonNumberField(json, "folder_bytes", String(bytes))) return false;
  return writeModelMetadataJson(name, json);
}

bool getModelMetadataResin(const String &name, double &resinMl) {
  String json;
  if (!readModelMetadataJson(name, json)) return false;
  return readJsonNumberField(json, "resin_ml", resinMl);
}

bool getModelMetadataSlicedLayerHeight(const String &name, double &mm) {
  String json;
  if (!readModelMetadataJson(name, json)) return false;
  return readJsonNumberField(json, "sliced_layer_height_mm", mm);
}

// "Flat print" risk: the firmware assumes source PNGs are 0.05 mm pitch, so any
// other sliced layer height comes out wrong (usually flat). 0 = unknown (no
// config.ini / old model) -> not flagged.
bool slicedIsFlat(float mm) {
  return mm > 0.0f && (mm < 0.049f || mm > 0.051f);
}

bool getModelMetadataConnectPublicId(const String &name, String &publicId) {
  String json;
  if (!readModelMetadataJson(name, json)) return false;
  return readJsonStringField(json, "connect_public_id", publicId);
}

bool setModelMetadataResin(const String &name, double resinMl) {
  String json;
  if (!readModelMetadataJson(name, json)) {
    ModelSummary summary;
    if (!modelSummaryFromSourceLayers(countImportModelSourceLayers(name), summary)) return false;
    ModelImportOptions createOptions;
    createOptions.source = "unknown";
    if (!writeModelMetadataFile("/" + name, name, summary, createOptions)) return false;
    if (!readModelMetadataJson(name, json)) return false;
  }

  if (!replaceJsonNumberField(json, "resin_ml", String(resinMl, 2))) return false;
  replaceJsonBoolField(json, "resin_estimated", true);
  return writeModelMetadataJson(name, json);
}

bool updateModelMetadataConnectShare(const String &name, const ModelImportOptions &options,
                                     const String &sharedModelName) {
  String json;
  if (!readModelMetadataJson(name, json)) {
    ModelSummary summary;
    if (!modelSummaryFromSourceLayers(countImportModelSourceLayers(name), summary)) return false;
    ModelImportOptions createOptions;
    createOptions.source = "unknown";
    if (!writeModelMetadataFile("/" + name, name, summary, createOptions)) return false;
    if (!readModelMetadataJson(name, json)) return false;
  }

  replaceJsonBoolField(json, "connect_shared", true);
  if (sharedModelName.length()) replaceJsonStringField(json, "connect_model_name", sharedModelName);
  if (options.connectPublicId.length()) replaceJsonStringField(json, "connect_public_id", options.connectPublicId);
  if (options.connectUrl.length()) replaceJsonStringField(json, "connect_url", options.connectUrl);
  if (options.originalCredits.length()) replaceJsonStringField(json, "original_credits", options.originalCredits);
  if (options.licenseName.length()) replaceJsonStringField(json, "license", options.licenseName);
  if (options.resinKnown) {
    replaceJsonNumberField(json, "resin_ml", String(options.resinMl, 2));
    replaceJsonBoolField(json, "resin_estimated", true);
  }
  return writeModelMetadataJson(name, json);
}

String tempModelPath(const char *prefix) {
  return String("/") + prefix + "_" + String((uint32_t)millis());
}

bool commitTempModel(const String &tempDir, const String &destDir, bool replace) {
  bool destIsDir = false;
  bool destExists = sdPathExists(destDir, &destIsDir);
  if (!destExists) return SD.rename(tempDir.c_str(), destDir.c_str());
  if (!replace || !destIsDir) return false;

  String backupDir = tempModelPath(".tm_backup");
  if (sdPathExists(backupDir)) deleteModelFolder(backupDir.c_str(), false);

  if (!SD.rename(destDir.c_str(), backupDir.c_str())) return false;
  if (SD.rename(tempDir.c_str(), destDir.c_str())) {
    deleteModelFolder(backupDir.c_str(), false);
    return true;
  }

  // Best-effort rollback: keep the old model available if the final rename
  // failed after moving it aside.
  SD.rename(backupDir.c_str(), destDir.c_str());
  return false;
}

bool unpackModelToEmptyDir(const char *zipPath, const char *destDir, ModelSummary &summary) {
  char entry[256];
  const int BUFSZ = 4096;

  if (!scanZipModel(zipPath, summary)) return false;

  // UNZIP object is ~40 KB -> allocate on heap only while unpacking.
  // Never make it global/static (overflows WROOM DRAM at link time).
  UNZIP *zip = new (std::nothrow) UNZIP();
  uint8_t *buf = (uint8_t *)malloc(BUFSZ);
  if (!zip || !buf) {
    if (zip) delete zip;
    if (buf) free(buf);
    return false;
  }

  SD.mkdir(destDir);

  bool ok = true;
  int done = 0;
  int minN = 0x7FFFFFFF;
  if (zip->openZIP(zipPath, zipOpen, zipClose, zipRead, zipSeek) != UNZ_OK) {
    delete zip; free(buf);
    deleteModelFolder(destDir, false);   // made above, still empty
    return false;
  }
  zip->gotoFirstFile();
  do {
    zip->getFileInfo(NULL, entry, sizeof(entry), NULL, 0, NULL, 0);
    int n = layerIndexFromEntry(entry);
    if (n >= 0 && n < minN) minN = n;
  } while (zip->gotoNextFile() == UNZ_OK);
  zip->closeZIP();

  DBG("Unpack: %d layers (min index %d)\n", summary.sourceLayers, minN);

  // Painted once; the loop below only grows the bar and rewrites the counter.
  netProgressStart("Unpacking layers", "");
  // SD-prog: total known up front, so the first status poll of this job cannot
  // answer with the previous one's numbers (the loop services polls before it
  // updates the count).
  sdJobDone = 0; sdJobTotal = summary.sourceLayers;

  if (zip->openZIP(zipPath, zipOpen, zipClose, zipRead, zipSeek) != UNZ_OK) {
    delete zip; free(buf);
    deleteModelFolder(destDir, false);   // made above, still empty
    return false;
  }
  zip->gotoFirstFile();
  do {
    zip->getFileInfo(NULL, entry, sizeof(entry), NULL, 0, NULL, 0);
    int n = layerIndexFromEntry(entry);
    if (n < 0) continue;

    String outPath = String(destDir) + "/" + String(n - minN + 1) + ".png";
    SD.remove(outPath.c_str());
    File out = SD.open(outPath.c_str(), FILE_WRITE);
    if (!out) { ok = false; break; }

    if (zip->openCurrentFile() != UNZ_OK) { out.close(); ok = false; break; }
    int rc;
    while ((rc = zip->readCurrentFile(buf, BUFSZ)) > 0) {
      out.write(buf, rc);
      summary.folderBytes += (uint32_t)rc;   // free: these bytes are in hand
    }
    zip->closeCurrentFile();
    out.close();
    if (rc < 0) { ok = false; break; }

    done++;
    sdJobDone = done;   // SD-prog: the same count the screen shows, to /api/status
    if (done % 20 == 0 || done == summary.sourceLayers)
      netProgressCount(done, summary.sourceLayers);
    #if ENABLE_NETWORK
    sdJobService();   // keep answering status polls during a long unpack (1-33)
    #endif
  } while (zip->gotoNextFile() == UNZ_OK);
  zip->closeZIP();
  delete zip;
  free(buf);

  if (!ok || done != summary.sourceLayers) {
    deleteModelFolder(destDir, false);
    return false;
  }
  return true;
}

// ===================================================================================
// ZIP / SL1 unpacker
// Pass 1: find lowest layer number and count. Pass 2: extract each *.png
// as /<dest>/<n - min + 1>.png so the stock firmware (which probes 1.png,
// 2.png, ... with no gaps) sees a valid model regardless of source format.
// ===================================================================================
bool importZipModel(const char *zipPath, const String &requestedName,
                    const ModelImportOptions &options,
                    ModelImportResult &result, String &error) {
  String baseName = safeModelName(requestedName);
  String finalName = baseName;
  String destDir = "/" + finalName;
  bool destIsDir = false;
  bool exists = sdPathExists(destDir, &destIsDir);

  // Replace only ever swaps out a model. Anything else under that name - a
  // folder without 1.png, a plain file - is not ours to delete: keep it and give
  // the new model its own name instead (security audit 09-17).
  bool renameInstead = false;
  if (exists && options.replace) {
    File probe = SD.open((destDir + "/1.png").c_str());
    bool isModel = destIsDir && probe;
    if (probe) probe.close();
    renameInstead = !isModel;
  }

  if (renameInstead) {
    finalName = uniqueModelName(baseName);
    destDir = "/" + finalName;
    exists = false;
  } else if (exists && !options.replace) {
    if (!options.autoRename) {
      error = "model exists";
      return false;
    }
    finalName = uniqueModelName(baseName);
    destDir = "/" + finalName;
    exists = false;
  }

  String tempDir = tempModelPath(".tm_unpack");
  if (sdPathExists(tempDir)) deleteModelFolder(tempDir.c_str(), false);

  ModelSummary summary;
  if (!unpackModelToEmptyDir(zipPath, tempDir.c_str(), summary)) {
    error = "unpack failed";
    return false;
  }

  // Stamped here rather than by each caller: every road into the card - dashboard
  // upload, slicer save, PrusaSlicer "Send to printer", import from the card -
  // ends in this one function, so one line covers them all.
  ModelImportOptions stamped = options;
  stamped.importSeq = nextImportSeq();
  stamped.createdEpoch = telemetryEpochNow();   // 0 when NTP never synced

  if (!writeModelMetadataFile(tempDir, finalName, summary, stamped)) {
    deleteModelFolder(tempDir.c_str(), false);
    error = "metadata write failed";
    return false;
  }

  if (!commitTempModel(tempDir, destDir, exists && options.replace)) {
    deleteModelFolder(tempDir.c_str(), false);
    error = "model swap failed";
    return false;
  }

  result.finalName = finalName;
  result.renamed = finalName != baseName;
  result.summary = summary;
  return true;
}

// ===================================================================================
// On-device import: OK on a .sl1/.zip entry in the Print list
// ===================================================================================

/**
 * @brief Convert the selected archive from the SD root into a printable
 * model folder (same pipeline as a network upload). Deletes the archive on
 * success so files don't pile up; on failure the partial model folder is
 * already removed by the temp-dir import pipeline.
 */
void importSelectedArchive() {
  String src = "/" + String(foldersel_long);
  String name = safeModelName(String(foldersel_long));
  netMessage("Importing:", foldersel.c_str());
  ModelImportOptions options;
  options.autoRename = true;
  options.source = "sd_import";
  ModelImportResult result;
  String error;
  // Job flags: the web rejects SD-touching requests meanwhile (printerBusy) and
  // the unpack loop answers status polls (1-33) - loop() context, so it's safe.
  #if ENABLE_NETWORK
  sdJobKind = "import"; sdJobName = name; sdJobRunning = true;
  sdJobDone = sdJobTotal = 0;   // SD-prog: never show the previous job's count
  #endif
  bool ok = importZipModel(src.c_str(), name, options, result, error);
  #if ENABLE_NETWORK
  if (!ok) { sdImportFails++; sdImportFailName = name; }   // before the job clears
  sdJobRunning = false; sdJobKind = ""; sdJobName = "";
  sdJobDone = sdJobTotal = 0;
  if (ok) sdRev++;   // 0-28: dashboards refresh their SD list
  #endif
  if (ok) {
    SD.remove(src.c_str());
    netMessage("Model ready:", result.finalName.c_str());
    if (slicedIsFlat(result.summary.slicedLayerHeightMm)) {
      delay(1500);
      netMessage("Not sliced at 0.05mm!", "Prints may be flat");
    }
  } else {
    netMessage("Import FAILED", foldersel.c_str());
  }
  delay(1500);
}
