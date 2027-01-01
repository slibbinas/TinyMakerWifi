# TinyMakerWifi

Modified and extended firmware for the open-source **TinyMaker** MSLA resin 3D printer. The main additions: **WiFi connectivity**, **OTA updates**, and **direct model upload from PrusaSlicer** - no more SD card shuffling.

![TinyMaker palm-sized resin 3D printer](Images/Palm_Sized.jpg)

🌐 **[tinymakerwifi.com](https://tinymakerwifi.com)** - the project site: what the firmware does, how to get started, community links and an *Open my printer* shortcut.

🧪 **[Live demo](https://tinymakerwifi.com/demo/)** - the real web dashboard driving a simulated printer: start a print, watch the 3D progress, poke through Settings. Nothing to install, no printer needed.

📖 **[Illustrated user manual](https://slibbinas.github.io/TinyMakerWifi/manual/)** - step by step from the first flash to Home Assistant, with screenshots and an FAQ. Also one tap away from the printer's dashboard (the *Manual* link in the header).

📝 **[Changelog](CHANGELOG.md)** - what each version added and who contributed it, in plain language.

💬 **[Feedback](https://tinymakerwifi.com/feedback/)** - what works, what doesn't, what's missing. Photos welcome, no account needed; the dashboard header links it too.

## Features

* **WiFi setup via captive portal** - no credentials in code, configured from your phone on first boot
* **Several WiFi networks, and the printer's own WiFi** - up to 3 networks are remembered and the printer joins the one in range it used last; hold UP at power-on to pick one, add a new one, or make the printer a WiFi network itself (**Own WiFi**, no router needed). See [Several networks & Own WiFi](#several-networks--own-wifi)
* **Direct upload from PrusaSlicer** ("Send to printer" button) - the printer emulates the Prusa SL1 network protocol
* Automatic unpacking of uploaded `.sl1` / `.zip` files into the layer format the stock firmware expects (works with both PrusaSlicer and UVtools numbering). A model sliced for a different printer - layers wider than the 320 px screen - is refused with a *re-slice it for TinyMaker* message, on the printer and in the dashboard, instead of being started
* New **System** menu on the printer: WiFi Info (SSID, signal, IP, reset), **Advanced** settings, **Statistics**, firmware Update, About
* **Advanced menu on the printer** - screen timeout, dry run, the resin-tracking controls (Set VAT full, low-resin pause, warn threshold, ask-refill) and **WiFi / Web control on-off switches**, all without a computer *(contributed by [@Briadark](https://github.com/Briadark))*
* WiFi status indicator (green/grey dot) on the main menu
* **Model deletion from the printer** - long-press OK on a model in the Print menu
* **Import from SD card** - copy an `.sl1`/`.zip` onto the card and it shows up in the Print menu (in blue); press OK to convert it into a printable model. Works without any network, the archive is removed after a successful import
* **Lifetime print-hours & UV LED hours counters** - the System → Statistics screen shows total printing time and total LED-on time (the LED ages by lit time; dry runs don't count). Stored in NVS, survives firmware updates
* **Settings backup & restore** - one file holds every setting and the lifetime counters: download it, keep it on the SD card, and after a full USB reflash the printer offers to restore everything on first boot. The dashboard shows the SD backup's date, has a one-click **Restore from SD**, and can optionally **auto-backup to TinyMaker Connect** *(contributed by [@Briadark](https://github.com/Briadark))*
* **Boot update check** - shortly after WiFi connects at boot the printer checks for new firmware and offers *Install / Later* right on the screen (switchable) *(contributed by [@Briadark](https://github.com/Briadark))*
* **Boot animations** - pick the animation the printer plays at power-on (System → Advanced, or staged in the dashboard and applied with *Save config*), preview it with **Show** right on the printer's screen, install new ones one-click from the **Default library** or the community site, or **Shuffle** a random one each boot *(base contributed by [@Tann2019](https://github.com/Tann2019))*
* **Exposure calibration test** - cures an 8-bar test strip straight from the printer (System → Advanced), each bar a different exposure; no slicer or SD file needed
* **Trash on the SD card** - deleting a model in the dashboard is instant and can be undone; *N hidden* shows what else is on the card and why, and the last print is marked in the list with how it ended
* **LCD test** - shows 5 patterns (white, checkerboard, rows, columns, frame with a cross) on the masking screen, so a faulty screen or ribbon cable can be told from a faulty file (System → Advanced → Resin; vat off, white paper on the screen)
* **Clean Resin Vat** (Maintenance) - full-screen UV exposure cures a thin skin over the vat so debris lifts out in one piece (stock TinyMaker feature, kept and counted into LED hours)
* **Named resin profiles** - one resin, one recipe: layer height, both exposures, base and transition layers, all four lift settings, the resin’s density with its weighing calibration, plus a **grey threshold** (anti-aliased edge pixels the resin does not cure are drawn black) and a **wait before exposure** (the UV stays off while a thick resin flows back). Switching resin is one press instead of ten fields. Four profiles are **built into the firmware** - two resins at both layer heights, `Fast fine` / `Fast draft` and `Slow fine` / `Slow draft` (so the list is never empty - no SD card, no network, after a factory reset). The two `Fast` profiles ship with a weighing calibration measured on this printer - a multiplier plus about 0.6 ml of film that stays on the plate each print - while the `Slow` pair starts uncalibrated until you weigh a print. A **library of ready-made profiles** can be installed from the picker; a “✓ tested by” badge means someone actually printed with that resin on this printer. Pick the resin from the dashboard’s main view, from Settings → Print, or at the machine under System → Advanced → Resin
* **Resin usage estimate** - press UP on the print preview to estimate the resin a model needs - shown in ml AND in vat fills (e.g. `12.4 ml = 0.8 VAT`; vat size adjustable 10–40 ml in Settings, default 15). Live ml is shown while printing
* **Resin level tracking** - the printer keeps an estimate of how much resin is left in the VAT, warns before starting a print with too little, and can optionally pause mid-print for a refill (see [Resin level & refills](#resin-profiles-level--refills))
* **Model preview in the dashboard** - click any SD model: the browser rebuilds the shape from the sliced layers and draws it in the **Model preview** card as a smooth, GPU-rendered 3D model (three.js, cached on the SD card - falls back to the built-in renderer without it), with a compact info line (layers, height, time, resin) and a quick `~ml` resin estimate - click it to run the exact scan. The card's title names the model it is showing and is a link back to it in the SD list - including while printing, when the title reads *Printing 42% · Tooth*
* **Slice in the browser** - the dashboard slices STL files itself, on by default: choose an STL (or drag it onto the slicer block), get supports and a raft, stand the part on a face (**Place on face**) or at an exact angle (**Angle**, **Corner**), preview the result in 3D and 2D/UV - the layer slider cuts the part open to the solid area the printer cures - and send it to the SD card ready to print; a long slice can be stopped. The slicer module is fetched once, kept on the SD card (survives firmware updates, works offline afterwards) and every byte is verified against a file list the printer checks for our signature (the same keys as firmware updates)
* **Safe model uploads** - uploads unpack into a temporary folder and replace the old model only after unpacking succeeds; a name conflict asks *Replace / Rename / Cancel* (PrusaSlicer re-uploads just replace) *(contributed by [@Briadark](https://github.com/Briadark))*
* **3D print progress** - while printing, the dashboard shows the same 3D view filling up in real time: the printed part in color, the rest as a ghost outline. Zero load on the printer (the browser renders from prefetched layers)
* **WiFi reset** - from the System menu, or by holding the BACK button while powering on
* **Web dashboard** - open the printer's IP in a browser: SD manager (upload - or drag an `.sl1`/`.zip` onto it - delete, start), live print status with pause/resume/stop and finish-time estimate, device config and a dry-run test mode - with a **light / dark / system theme**, a dismissible **Getting Started** checklist, contextual **?** help next to the tricky settings, an always-on **Model preview** card (remembers the last previewed model) and a **PWA manifest** so the dashboard pins to a phone's home screen with the project icon. While a print runs, the slicer and SD cards fold to their headers and stay locked until it ends *(initial version contributed by [@Briadark](https://github.com/Briadark))*
* **Power-loss resume** - a checkpoint on the SD card lets the printer pick a print back up after an outage instead of starting over, or safely lift the plate off a stuck print (up only, never into the vat). Answer the prompt at the printer **or from the dashboard on your phone** - a first for a resin printer in this class *(checkpoint engine contributed by [@Tann2019](https://github.com/Tann2019))*
* **MQTT / Home Assistant** - optional integration with auto-discovery: print state, layers, resin used, **resin left + low-resin alert**, run/remaining time as HA sensors
* **Telegram, WhatsApp or Discord notifications** - the printer messages you when a print **finishes** (with time and resin used), **pauses for low resin**, is **canceled**, or when **power comes back** after an outage interrupted a print. Pick one channel: a Telegram bot, WhatsApp through the free CallMeBot gateway, or a Discord channel webhook - each with inline **?** setup help and a *Send test* button. *(Telegram is tested daily; WhatsApp and Discord ship untested - they ride on your own CallMeBot key or channel webhook, so the only test that proves anything is yours. Reports welcome, working or not.)*
* **TinyStatus watch app** - a separate Wear OS app, [TinyStatus on Google Play](https://play.google.com/store/apps/details?id=lt.vsid.tinystatus), puts time left, the layer, resin left and a progress ring on your wrist and watch face, and buzzes when a print ends or the resin runs low. It only reads - see [On your wrist: TinyStatus](#on-your-wrist-tinystatus)
* **Anonymous usage ping and crash reports** (optional) - once per firmware version the printer sends a one-way hash of its MAC address, the firmware version and the lifetime print hours, so we know how many printers are out there. If it restarts unexpectedly or dies in the middle of a print, it also sends a short crash report: the same hash, the firmware version, why it restarted, the layer the print stopped at and roughly when, and - after a crash - the program addresses where it happened plus a fingerprint of the exact firmware build, so the fix can find the line. No models, settings or network details, ever - switch both off under Settings → Network → *Anonymous usage ping*
* **Firmware updates over WiFi** - self-update from the printer (System → Update) or from the dashboard's **Settings → Update** pane (install latest, pick **any version** from a list, or upload a file). Self-update follows the stable channel; betas are offered only in that version list, so no printer installs one by itself. PlatformIO OTA for developers. Flashing is blocked while printing.
* Everything is switchable: WiFi and Web control can be turned off right on the printer (System → Advanced), and build switches still let developers compile the original, network-free firmware from the same code base

## Screens

The small status display drives the whole UI - first-boot WiFi setup, wireless upload, resin estimate and guarding, device toggles, and self-update:

![TinyMaker WiFi - printer UI screens](Images/mockups/printer-screens.png)

## Hardware

Stock TinyMaker electronics - **ESP32-WROOM-32E-N4** (4 MB flash, no PSRAM). No hardware modifications required; WiFi is already on the module.

## Installing the firmware

Three ways to get the firmware onto the printer - the first is by far the easiest.

### Method 1: Web flasher (recommended)

**[flash.tinyowllabs.com/tinymakerwifi](https://flash.tinyowllabs.com/tinymakerwifi)** installs the firmware straight from your browser - nothing to download or install. It can also back up the printer's whole flash first and put that backup back later:

1. Connect the printer to your computer via USB.
2. Open the web flasher in **Chrome or Edge** (they support Web Serial; Firefox/Safari don't).
3. Click **Connect** and select the printer's serial port (unsure which? unplug/replug the USB cable and watch which entry appears).
4. Optional but wise: **Back up** - saves the printer's current flash to your computer, so you can return to it with **Restore**.
5. **Install** - pick **Stable** (or **Beta**) and the tool fetches that release itself. The printer restarts when it finishes.

If your computer does **not** recognize the printer over USB, install the CH340 driver from the `Driver` folder of this repository (`CH341SER.EXE`), then try again.

The earlier flasher, **[connect.tinymakerwifi.com/flash.php](https://connect.tinymakerwifi.com/flash.php)** *(contributed by [@Briadark](https://github.com/Briadark))*, still works as an alternative.

#### Flashing fails partway (`Timeout`)?

If the flasher connects and then dies partway through writing, the transfer speed is almost always the culprit - not the browser:

1. **Connect again.** After a failed try the flasher uses a slower speed on the next **Connect**. It takes a few minutes instead of ~30 seconds, but it tolerates marginal cables and USB-serial chips far better.
2. **Swap the USB cable.** Charge-only cables and cables with thin data lines are the second most common cause. Use a short, known-good data cable.
3. **Plug straight into the computer**, not through a hub, dock, monitor or keyboard port.
4. **Update the CH340 driver** (see above) - an old Windows-bundled driver produces exactly this symptom.
5. **Several ports in the picker?** Unplug the printer, reopen the port picker, plug it back in, and choose the entry that appears.

Still stuck after all five? Open an [issue](https://github.com/slibbinas/TinyMakerWifi/issues) with the flasher log (**Details → Copy log**).

### Method 2: Already running TinyMakerWifi? Update over WiFi

No USB needed - use `System → Update` on the printer or the dashboard's **Settings → Update** pane. See [Wireless Firmware Updates](#wireless-firmware-updates).

### Method 3: Manual flashing (fallback & developers)

Download the latest **`firmware-full.bin`** from the [Releases](https://github.com/slibbinas/TinyMakerWifi/releases) section of this repository.

> ⚠️ **Which file do I need?** Releases contain two files and they are NOT interchangeable:
>
> | File | Used for | How |
> |---|---|---|
> | **`firmware-full.bin`** | **First-time USB flashing** (this section) | USB flash tool, address **`0x0`** |
> | `firmware.bin` | Wireless updates **only**, after this firmware is already installed | Browser, `http://tinymaker.local/update` |
>
> Flashing `firmware.bin` over USB will **not** work correctly: it lacks the bootloader and partition table, so the printer either won't boot (if flashed at `0x0`) or OTA updates will be broken (if flashed at `0x10000` over the stock firmware).

**Option A: generic web esptool** - [https://esptool.spacehuhn.com/](https://esptool.spacehuhn.com/) in Chrome/Edge: click **Connect**, pick the port, **remove all pre-filled entries**, click **ADD**, upload your **`firmware-full.bin`** with its address set to **`0`**, then **Program** and power cycle.

**Option B: Espressif Flash Download Tool (Windows)** - if you prefer the official desktop tool:

1. Get **`flash_download_tool.zip`** from the `Flash_Installer` folder of this repo (or the official [Espressif Flash Download Tool](https://docs.espressif.com/projects/esp-test-tools/en/latest/esp32/production_stage/tools/flash_download_tool.html) page). **Extract the ZIP fully before running.**
2. Run the extracted `flash_download_tool_xxx.exe`.
3. In the "Download Tool" window, select **ESP32** and **Develop** mode.
4. Configure the settings **exactly** as follows (wrong settings are the most common cause of a non-booting printer):
    * **SPI Speed:** 40 MHz
    * **SPI Mode:** DIO
    * **Flash Size:** 32 Mbit (4MB)
5. Click the three dots `...` next to the first row and select **`firmware-full.bin`** (not `firmware.bin`!).
6. In the address field next to the file, enter **`0x0`** (zero - not `0x10000`).
7. Ensure the checkbox on the left of the file path is **checked** - without it the tool flashes nothing and still reports success.
8. Select the correct **COM port**, click **START**, and power cycle the printer when it says "FINISH".

Note: the first boot after flashing may take a few seconds longer than usual, and the printer will start the `TinyMaker-Setup` WiFi access point (see below). Printer settings (exposure, layer height, etc.) reset to factory defaults.

## First WiFi setup

1. Power on the printer. On first boot it starts a **`TinyMaker-Setup`** access point.
2. Connect to it with your phone - a captive portal opens automatically (or browse to `http://192.168.4.1`).
3. Select your home WiFi network and enter the password.
4. The printer connects and briefly shows its IP address; credentials are stored, so next boots connect automatically (~5 s) - animated signal bars on the boot screen turn green when connected. If the saved network is unreachable, the printer simply boots in offline mode after 15 s - printing from SD works as always.

<img src="Images/mockups/wifi-setup-phone.png" width="240" alt="TinyMaker-Setup captive portal as seen on a phone">

WiFi status, signal strength and IP are always visible under **System → WiFi Info**.

### Several networks & Own WiFi

The printer remembers up to **3 networks** - every network it joins is kept - and at power-on
joins the one in range it used most recently. Moving between home, a workshop and a phone
hotspot needs no setup; when all 3 places are taken, a new network replaces the one unused for
the longest time.

**Hold UP while powering on** to choose yourself (UP/DOWN pick, OK uses it):

* **Auto** - the printer picks as above (also what BACK or 30 s without a press gives).
* **1, 2, 3** - join that saved network this time.
* **Own WiFi** - no router needed: the printer becomes a WiFi network (`TinyMaker-XXXX`) and the
  screen shows its name, password and the address to open (`192.168.4.1`); they are also under
  System → WiFi Info. It stays on across restarts until **Auto** is picked.
* **New network** - opens the `TinyMaker-Setup` portal to add one; the saved ones stay.

The dashboard lists the saved networks under **Settings → Network**, with **Forget**.

### Resetting WiFi

Two ways to erase every saved network (and the Own WiFi choice):

* **From the menu:** System → WiFi Info → press OK → confirm. The printer erases the credentials, reboots and starts the `TinyMaker-Setup` portal again.
* **Emergency reset:** hold the **BACK** button while powering the printer on. Use this if the printer keeps trying to connect to an old network and you can't reach the menu in time.

## PrusaSlicer setup

1. Import the TinyMaker printer profile (`TinyMaker.ini`, in this repo) via *File → Import → Import Config*.
   **Then save each of the three presets** - click the floppy-disk icon next to *Print settings*, *Material* and *Printer* and accept the names. Imported presets are temporary until saved, so without this step PrusaSlicer forgets the printer every time you close it, and you start over.
2. Add a **physical printer**: click the cog icon next to the printer profile → *Add physical printer*:
   * **Name:** anything (e.g. `TinyMaker WiFi`)
   * **Hostname, IP or URL:** `tinymaker.local` (or the printer's IP shown in System → WiFi Info)
   * **API Key:** any text (not verified)
   * Note: The printer emulates the Prusa SL1 network protocol.
3. Click **Test** - it should report a successful connection (printer must be on and connected to WiFi).
4. Slice and press **Send to printer**. The printer shows *Receiving → Unpacking → Model ready*, and the model appears in the **Print** menu.

<p>
  <img src="Images/mockups/prusaslicer-physical-printer.png" width="440" alt="PrusaSlicer: add a physical printer pointing at tinymaker.local with API key auth">
  &nbsp;
  <img src="Images/mockups/prusaslicer-send-to-printer.png" width="440" alt="PrusaSlicer: select the TinyMaker WiFi printer and press Send to printer">
</p>

**Always slice with the 0.05 mm profile.** Unlike FDM, the printed layer height is set **on the printer** (Settings → Layer Height), not by the sliced file - the file is just a stack of 0.05 mm images, and at the 0.10 mm printer setting the firmware takes every other image. Maximum model size: 1200 layers = 60 mm. If prints come out **flat or the wrong height**, check that PrusaSlicer's *Print settings* still show **0.05 mm** - an update or the wrong preset can silently reset it, and the printer can't detect it from the file.

## Slice in the browser

No slicer installed, and nothing to install: the dashboard slices STL files itself, and since
0.17.6 it is on from the start - the **STL slicer** card is right there on the dashboard. (It
can be switched off under Settings → Network → *STL slicer in the dashboard*.) Choose an STL, let it stand the right way up, then press **Slice**.

Two switches decide how the slicer places the part on its own. **Fit by:** *flat* lays it on
its widest side, *supports* searches for the rotation that needs the fewest supports, the way
PrusaSlicer does. **Size:** *keep* leaves your size and scales down only when the part does not
fit, *max* makes it as large as the plate allows, up to 300 %. The **Fit** button on the 3D view
puts the part back the way the two switches say; **Lay flat**, **Flip over**, **Tilt 90** and
**Rotate 90** are there when you want to decide yourself.

Below sit six more settings, and **Reset to defaults** puts them all back (Fit by and Size
included): **Supports** (regular or tree), **Strength**, **Placement**, **Tip**, **Raft layers**
and **Smoothing**.
The raft is counted **in layers, not millimetres**. The file is always sliced at 0.05 mm and
the printer decides how many of those images to expose, so the same setting means different
millimetres at a different layer height. The default is **3 layers**; the choice is 2, 3 or 6.
One layer is not offered any more - the pad does not bond to the part at all. Measured here:
a printed pad comes out about 0.15 mm thicker than asked, so 3 layers lands on the ~0.3 mm a
PrusaSlicer plate gives and lifts off with a spatula without force. A thicker raft costs
resin, not time - unless the part is lifted off the plate: then it adds layers too.

You get the result before anything is sent anywhere: the part on its raft in 3D, layer by
layer in 2D, and the numbers that matter underneath - size, triangles, layer count, supports
and the resin estimate. **Send to printer** then puts it on the SD card, ready to print;
**Discard** throws it away and costs nothing.

Beyond the automatic placement: **Place on face** lights up every flat face the part can stand
on - click one; **Angle** turns it by exactly the degrees you type for X, Y and Z, and **Corner**
stands it on a corner (handy for test cubes). While slicing, the button turns into a red
**Stop**.

The slicer is a **module the printer keeps on its own SD card**: fetched once from our GitHub
Pages, verified byte-for-byte against a signed file list, and used from the card afterwards - so it
works with no internet and survives firmware updates. Everything is sliced at 0.05 mm, the
same as every other model here.

<img src="Images/mockups/browser-slicer.png" width="400" alt="A model sliced in the browser: the preview shows the part in orange standing on its raft with 180 support pillars in blue, and the slicer card reports the time, the layers, the resin and the supports it added">

## Importing models from the SD card

No network? Copy an `.sl1` or `.zip` (exported by PrusaSlicer/UVtools) into the **root** of the SD card. It appears in the **Print** menu in **blue** among the models - press **OK** to convert it (progress is shown). When done, the new model appears in the list and the archive is deleted from the card. Long-press OK on a blue entry deletes the archive without importing.

## Deleting uploaded models

In the **Print** menu, **press and hold OK for ~1.5 seconds** on a model - a *Delete model?* confirmation appears (release the button first, then **OK = Delete**, **Back = No**). Deletion removes the whole model folder from the SD card and shows a progress bar (large models take a while - hundreds of layer files). A short OK press starts printing as usual.

In the **dashboard**, *Delete* moves the model to a trash on the card instead: it is instant, **Restore** brings the model back, and **Empty trash** frees the space. The trash still takes space until you empty it.

## Web dashboard

Open the printer's IP address in any browser for the full dashboard *(initial version contributed by [@Briadark](https://github.com/Briadark))*: live print status and controls, SD card management with one-click start/import, device settings, backups and firmware updates - all in tabs styled to match the printer's UI.

In a narrow window - a phone, or half a screen - everything is one column:

<img src="Images/screenshots/dashboard-idle.png" width="430" alt="The dashboard in a narrow window: one column, with the status card, the model preview and the SD manager stacked">

On a desktop-sized screen it spreads into two columns:

<img src="Images/mockups/web-dashboard.png" width="820" alt="The dashboard on a wide screen: two columns, with status and model preview on the left, the STL slicer and SD manager on the right">

While a print runs, the status card counts the current phase down next to its name - *Curing · 9s* - and a small dot says whether the printer answered just now or is mid-move. That matters on this hardware: one ESP32 drives the screen, the motor, the UV LED and the web server off a single SD card, so the dashboard is served in the gaps between layer moves. A pause of a few seconds with an amber *syncing* mark is the printer working, not the page hanging. How long the dashboard waits follows the print (the longest exposure plus 10 seconds); if your phone or laptop reaches the printer through a slow link such as a WiFi extender, give it more time under **Settings → Network → Wait while printing** - the value is kept in that browser only.

### 3D preview & live print progress

Every model on the SD card can be previewed in 3D - the browser rebuilds the shape from the sliced layers (the printer only streams a few dozen small files) and draws it inside the build-volume box. Start the print from the dashboard and the same view turns into a **live progress render**: the printed part fills in with color, the unprinted rest stays a ghost outline. It costs the printer nothing while printing.

There is no mesh to render - the model reaches the printer already sliced into images, so the shape is rebuilt from the layers themselves. The smooth surface comes from three.js on the GPU; the library is fetched once and then lives on the SD card, so the preview keeps working with no internet. Without the library (or on a browser without WebGL) a built-in canvas renderer takes over: only the surfaces the camera can actually see are drawn, each shaded from a normal estimated out of its neighbourhood, which is what makes blocky voxels read as a rounded object.

A real print in progress - a plate of teeth with supports, rendered live in the build-volume box:

<img src="Images/screenshots/printing-eta.png" width="430" alt="Real dashboard screenshot while printing: status with finish-time estimate, print controls and the live 3D print progress render">

## Advanced menu (WiFi and Web control switches)

**System → Advanced** on the printer *(contributed by [@Briadark](https://github.com/Briadark))* holds the device toggles - OK changes a value, Back returns:

Since 0.16 the items sit in **three groups** - Network, Resin and Display - so the list stays
short at every step, and each group row shows its own state at a glance (`WiFi On`,
`15.0 ml left`, `Sleep 60s`).

**Network**

| Item | What it does |
|---|---|
| **WiFi** | **On/Off - the whole network** (web, PrusaSlicer upload, MQTT, self-update) |
| Web control | On/Off - browser **actions**. Off = the dashboard turns view-only (watch, but no print control, SD changes, uploads or firmware updates) |
| MQTT | On/Off (shown once MQTT is configured in the dashboard) |
| Boot update | On/Off - whether the printer checks for newer firmware shortly after it connects |

**Resin**

| Item | What it does |
|---|---|
| Resin profile | Steps through the installed profiles and applies the one shown - the whole recipe for that resin |
| Set VAT full | Press after a **full** refill - restarts the level estimate from a full VAT; it does not measure what you poured |
| Low resin stop | On = mid-print, at *Stop (ml)*, the printer finishes the layer, lifts and pauses for a refill. On by default: below the stop level the VAT floor goes dry |
| Stop (ml) | The level that stops the print: 3 - 4 - 5 - 6 - 7 - 8 ml (OK cycles), default 4. Three is this VAT's measured floor, not a preference |
| Warn (ml) | The earlier heads-up, on the screen and on your phone: 5 - 6 - 7 - 8 ml, default 5. Keep it above the stop level |
| Ask refill | On = every print starts with a "VAT filled full?" question (Yes resets the estimate to a full VAT, so answer yes only after a full refill) |
| Power resume | On = the printer checkpoints as it prints and offers to resume after a power cut |
| Resume mode | **Balanced** checkpoints every 800 ms of plate movement, **Precise** every 400 ms |
| Pause lift | How high the plate rises when you pause to look at the print: 20-40 mm in 5 mm steps |
| Exposure test | Cures an 8-bar calibration strip around your Regular exposure - resin in the vat, no build plate |
| LCD test | 5 patterns on the masking screen with the UV on - vat off, white paper on the screen. OK = next pattern, Back = stop, the UV switches off by itself after 2 min |
| Dry run | Test prints without UV - motion and display only (the UV stays off *everywhere*, the vat-cleaning cycle included) |

**Display**

| Item | What it does |
|---|---|
| Idle timeout | Blank the status screen after 30 s...10 min of inactivity (Off = never). Only while idle - never mid-print |
| Boot animation | Which animation plays at power-on |

How the network switches behave:

* **WiFi Off** makes the printer fully offline, like the original firmware. Toggling WiFi asks *"Reboot now?"* - OK reboots and applies it immediately, Back applies it on the next power-up. Everything network-related disappears from the menus until WiFi is back on - **turning it back on is done right here (System → Advanced → WiFi)**, no reflash or reset needed.
* **Web control Off** makes the dashboard **view-only**: anyone on the network can still open it and watch the print (status, layers, resin left, SD contents, model details), but every action - print stop/pause, SD delete/upload, resin estimate, settings, Set VAT full, firmware updates - is disabled with a clear banner. PrusaSlicer/UVtools "Send to printer" and MQTT/Home Assistant keep working. Turning it back on is done on the printer (System → Advanced), since the settings form is among the things it locks.
* If WiFi is off and you open **System → Update**, the printer offers to enable WiFi temporarily just for the update.
* WiFi and Web control are also in the dashboard's Settings tab (with a confirmation - unchecking Web control locks you out of settings until it is re-enabled on the printer, and turning WiFi off from the browser reboots the printer).

Both switches default to **On**, and stay On after upgrading from an older version - nothing changes until you change it.

## Resin profiles, level & refills

<img src="Images/mockups/resin-profiles.png" width="330" alt="The resin picker: built-in and installed profiles, one marked tested by with a Buy link, and a line offering ready-made profiles to install">
<img src="Images/mockups/resin-recipe.png" width="430" alt="Settings, Print tab: the selected profile with its whole recipe - layer height, exposures, layers and the four lift settings - then Save, Save as and Rename, and the resin calibration by weight">

The printer has no resin sensor - instead it **keeps count**: every printed layer's cured volume (the same white-pixel estimate used for the ml counter) is subtracted from the VAT level. The estimate survives reboots and firmware updates.

* **"Resin left (est.)"** is shown on the dashboard; in Home Assistant it appears as a *Resin left* sensor plus a *Resin low* alert you can automate notifications on.
* **After a full refill**, tell the printer: **System → Advanced → Set VAT full** on the printer, or the **Set VAT full** button on the dashboard - it works while printing too. The estimate restarts from a **full** VAT (your VAT size setting): it does not measure what you poured, so fill it to the top. Pouring less leaves the printer believing it has more resin than it does.
* **Ask refill** (default On): every print begins with a *"VAT filled full?"* question - on the printer (OK = yes / Back = no) and in the browser - so the estimate stays honest even if you forget the button. Tidy users can turn it off (System → Advanced or dashboard Settings); the low-resin warning screen then still offers **UP = Full** as a shortcut.
* **While printing** the dashboard shows resin like layers: `used / ~total ml` (total = the fresh estimate when you ran one, otherwise a running average) plus *Resin left (est.)* in the VAT.
* **Before a print starts**, if the level is at/below the warning threshold (or a fresh ml estimate says the model needs more than what's left), the printer shows **"Low resin!"** with the numbers - Start anyway or Back. Starting from the browser asks the same in a dialog.
* **Low resin pause** (default On): mid-print, when the level drops to the threshold, the printer finishes the layer, lifts and pauses showing **"Fill VAT full!"** - do a full refill, press Set VAT full, then resume. Resume stays locked until the refill is marked, and only Stop works meanwhile; on the printer itself, confirming *"VAT filled full?"* marks it and resumes. The threshold (`Stop (ml)`, 3–8 ml, default 4) is set on the printer (System → Advanced) or in the dashboard's Settings tab.
* **Roughly 4 ml of every filling cannot be printed with.** The VAT is 42 × 52 mm inside, so a millimetre of resin is about 2.2 ml and a full 15 ml VAT is under 7 mm deep. Poured resin stops covering the whole floor at about 4 ml, and it clings to the walls, so the middle can open a dry patch a little above that. That is why the stop level cannot be set below 3 ml, and why a 15 ml VAT gives about 11 ml of printing per filling.

> ⚠️ It is an **estimate**, not a measurement - it doesn't account for resin sticking to models or drips, so treat it as a planning aid and glance at the real VAT now and then. Refills you don't confirm with "Set VAT full" won't be counted.

<a name="on-the-browser-toolbar-tinymaker-status-chrome-extension-preview"></a>

## On the browser toolbar: TinyMaker status (Chrome extension)

<p align="center"><img src="Images/screenshots/chrome-extension.png" width="360" alt="TinyMaker status extension: 42% on the toolbar icon and the popup with the print's layer, times and resin"></p>

A small Chrome extension puts the printer on the browser toolbar: the icon shows the print
progress (`42%`), `II` when paused, `SD` while the card is busy, a tick when a print has just
finished and `!` when the printer does not answer. Click it for the state, model, layer,
time left (with the finishing time), resin used and left, and a button that opens the
dashboard - or switches to it, if it is already open in a tab. It only reads the printer's status once a minute - it never changes anything.

**[Install it from the Chrome Web Store](https://chromewebstore.google.com/detail/tinymaker-status/bhfjpfjkhopfnfpapgahmaipdgmajlde)** - one click, and Chrome keeps it updated.

1. **Add to Chrome.** Its options page opens by itself.
2. Enter the printer's address - the same one you open the dashboard with (the printer shows
   it on the idle screen and under **System -> WiFi Info**), or `tinymaker.local` - and press
   **Save**. Chrome asks to let the extension read that one address: **Allow**.
3. Pin it so the icon stays on the toolbar: the puzzle icon at the top right -> the pin next
   to **TinyMaker status**.

Had the earlier zip installed by hand? Remove it in `chrome://extensions` first, otherwise you
get two icons. For the first months Chrome may call it *not trusted by Enhanced Safe Browsing* -
every new developer starts like that, and it clears on its own. Tested in Chrome; Edge has not
been tried yet.

## On your wrist: TinyStatus

<p align="center"><a href="https://play.google.com/store/apps/details?id=lt.vsid.tinystatus"><img src="https://raw.githubusercontent.com/slibbinas/TinyStatus/main/docs/img/tinystatus.gif" width="240" alt="TinyStatus on a Wear OS watch showing the printer's status"></a></p>

**[TinyStatus](https://play.google.com/store/apps/details?id=lt.vsid.tinystatus)** is a Wear OS app that shows what
this printer is doing without reaching for a phone: time left, which layer, how much resin
is still in the VAT, and a progress ring. It can watch a print in the background and buzz
your wrist when the print ends or the resin runs low, and it can put those numbers on your
**watch face** as complications.

It is **not firmware** - it installs on the watch, not on the printer, and it only reads.
It sends no commands, so it cannot start, pause or cancel anything.

* **Install:** free on [Google Play](https://play.google.com/store/apps/details?id=lt.vsid.tinystatus).
* **Had the older version from GitHub?** Uninstall it from the watch first: the Google Play
  version is signed with a different key and cannot install over it. Settings do not carry
  over, so add your printer again.
* **You need:** a Wear OS 4+ watch, the watch and the printer on the same Wi-Fi, and
  firmware **0.16.2 or newer** - that is what it has been tested against. Two fields
  arrive with **0.17.0**, and without them the app gets less precise rather than
  breaking: telling a cancelled print apart from a finished one falls back to the state
  code alone, and the low-resin warning uses the default 5 ml instead of the level you
  picked.
* **Several printers:** up to four by IP, swipe sideways to switch.
* **What it costs the printer:** `GET /api/status` every 5 s while the app is open, and
  nothing at all when it is closed - unless background watching is on, and then every
  30 s to 10 min (your choice) **only while a print is running**, stopping by itself
  20 minutes after it ends. `/api/config` is read once a day. No writes.

It lives in its own repository with its own releases, because it is an Android project and
this one is PlatformIO. If you are building something else against the printer, the API it
uses is documented in [docs/api.md](docs/api.md) - and the fields it reads are listed there
as a known consumer, so they will not be renamed out from under it.

## Wireless Firmware Updates

> 🔒 Firmware flashing is **blocked while the printer is printing**, and the web paths require **Web control** to be on. (Model upload from PrusaSlicer is separate - it works any time.)

Three ways to update:

* **On the printer (self-update, no computer):** `System → Update` shows the **installed** version and checks GitHub for the **latest**. If a newer one is available, the `Install` button lights up - press **OK** and the printer downloads and flashes it itself over WiFi.
* **From the dashboard - the Update tab:** shows installed vs latest with an **Install latest** button, a **version picker** (install any released version, downgrades ask for confirmation) and **Choose & flash…** for a `firmware.bin` file from [Releases](https://github.com/slibbinas/TinyMakerWifi/releases) or a local build.
* **For developers:** PlatformIO OTA - open `System → Update` on the printer (this path keeps the strict screen gate), then select the `env:tinymaker-ota` environment and Upload goes over WiFi.
* **The browser slicer updates separately.** As long as the slicer is on, the same Update tab holds a **Slicer module** card - the version on the printer’s SD card vs the latest published, with its own install button and version picker. A slicer update copies a few megabytes to the card; the printer never reboots for it, and a running print is never interrupted.

Every release carries our own signature. Before an update from the internet is installed, the printer checks that signature against a key built into its firmware and activates the download only if it matches byte for byte - so it no longer matters which certificate GitHub shows in your region or what the printer's clock says. If the check fails, nothing is installed and the printer says the update was refused. **Choose & flash…** (a file you pick) and USB flashing still work.

Do not power off during an update - and don't worry too much either: the dual OTA partition keeps the previous firmware if the update fails, and a new firmware counts as good only after it has run for a minute - if it crashes or loses power before that, the printer starts the previous one again.

<img src="Images/mockups/firmware-update-page.png" width="400" alt="The dashboard Settings → Update pane: installed version vs the stable channel, version picker, firmware.bin upload and the Slicer module card">

> The self-update needs the latest `firmware.bin` + a `version.txt` hosted on GitHub Pages. See [`Firmware_Hosting/`](Firmware_Hosting/) for the one-time setup and per-release steps.

## Building from source

Requirements: [VS Code + PlatformIO](https://platformio.org/).

1. Clone this repo.
2. Unpack the four vendor-verified libraries from `Firmware/Libraries/*.zip` of the original project into the `lib/` folder: `AccelStepper` (1.64), `Arduino_GFX` (1.2.0), `PNGdec` (1.0.1), `SdFat` (1.1.2). **Do not use newer versions from the registry** - the APIs changed.
3. `pio run` - the platform (`espressif32@6.5.0`, Arduino core 2.x) and the network libraries (WiFiManager, unzipLIB) are fetched automatically. Do not upgrade to Arduino core 3.x.
4. First flash goes over USB (`env:tinymaker`, CH340 serial); after that OTA works (`env:tinymaker-ota`).

Build switches at the top of the main `.ino` - **developers only**. To simply
turn WiFi off, use **System → Advanced → WiFi** on the printer instead; the
compile-time switch exists for building a binary with no network code at all:

```cpp
#define ENABLE_NETWORK       1   // 0 = original firmware behavior, no network code compiled in
#define ENABLE_SERIAL_DEBUG  1   // 0 = no serial output
```

## Support this project

If you find this project useful and want to support my work, you can [buy me a coffee via PayPal](https://paypal.me/Sidlauskas?locale.x=en_US&country.x=LT).

The dashboard asks once, too. After the third print that ran to the end with the UV on, a small dialog says thank you and offers a few amounts - each an ordinary link to that PayPal page - or **No thanks**. It is shown once per printer and never again, whatever you press; the printer never learns whether you paid. Failed prints and dry runs do not count.

The **Buy** links next to resin profiles are affiliate links: the shop pays this project a small share, at no extra cost to you. The dashboard says so next to them.

## Credits & Acknowledgements

* **The browser slicer's engine** - **PrusaSlicer's `libslic3r` 2.9.6** (© Prusa Research a.s.), compiled to WebAssembly from the **unmodified** upstream sources ([tag `version_2.9.6`](https://github.com/prusa3d/PrusaSlicer/tree/version_2.9.6), commit `b028299`) and used under the **[GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html)**. The rest of TinyMakerWifi remains MIT-licensed - the two are separate programs shipped side by side.
* **Original project:** [TinyMaker-Open-Source-3D-Printer](https://github.com/TinyMaker3D/TinyMaker-Open-Source-3D-Printer)
* **Original authors:** TinyMaker3D Team

## License

This project retains the original dual licensing of the TinyMaker3D project:

* **Firmware:** MIT License
* **Hardware:** CC BY-NC-SA 4.0

See `LICENSE.md` for full details and copyright notices.