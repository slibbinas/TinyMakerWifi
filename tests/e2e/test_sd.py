"""SD manager and the model preview: the list, picking a model, its numbers and
3D picture, upload, delete, collapsing the card."""
import pytest

from pultas import changed

ROW = "#filesList .file[data-n='%s']"


def rows(p):
    return p.js("[...document.querySelectorAll('#filesList .file')].map(r=>r.dataset.n)")


def test_sarasas_rodo_modelius(namai):
    """SD sąraše matomi modeliai iš printerio kortelės, ir kiekviena eilutė turi vardą."""
    p = namai
    names = rows(p)
    p.shot('SD sąrašas')
    assert names and all(names)
    assert set(names) <= set(p.js("filesItems.map(i=>i.name)"))


@pytest.mark.stendas('writes a model to the SD card')
def test_tas_pats_vardas_kitas_modelis(namai, modeliai, tmp_path):
    """Tuo pačiu vardu įkėlus kitą modelį peržiūra rodo tik naująjį: sluoksnių prašoma
    nauju adresu (kitaip naršyklė paduotų senus), o pulto atmintyje senų pjūvių nelieka."""
    p = namai
    from modeliai import sl1
    # The same number of layers, another shape: the 3D mesh used to be kept by name
    # and layer count alone, so only an equal count catches the old one being drawn.
    antras = sl1(tmp_path / 'bandymas.sl1', spindulys=20)
    # EXCEPTION: which URLs the browser is asked for cannot be read off the screen.
    p.js("""(()=>{window.__layers=[];const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
      Object.defineProperty(HTMLImageElement.prototype,'src',{configurable:true,get:d.get,set(v){
        if(String(v).startsWith('/api/files/layer'))__layers.push(String(v));d.set.call(this,v);}});return 0})()""")
    versijos, plociai = [], []
    for failas in (modeliai['sl1'], antras):
        p.js("__layers.length=0")
        # EXCEPTION: the OS file dialog cannot be driven (see test_ikelimas).
        p.page.set_input_files('#uploadFile', str(failas))
        # The upload number in the list says it landed. Not the "Upload complete" line: the
        # next status poll overwrites it, and a busy page can miss it altogether (CI 12-12).
        p.until("!uploadBusy&&filesItems.some(i=>i.name==='bandymas'&&i.importSeq&&String(i.importSeq)!==%r)"
                % (versijos[-1] if versijos else ''), timeout=90000)
        if not versijos:            # the second time the open preview must reload by itself
            p.click(ROW % 'bandymas')
        p.until("slicesCache.name==='bandymas'&&slicesCache.slices.length===20"
                "&&slicesCache.ver===modelStamp('bandymas')&&!previewLoadingName", timeout=90000)
        v = set(p.js("__layers.filter(u=>u.includes('name=bandymas')).map(u=>(u.match(/[?&]v=([^&]+)/)||[])[1]||'')"))
        assert len(v) == 1 and '' not in v, v
        versijos.append(v.pop())
        # EXCEPTION: the width of the drawn mesh, in cells - a picture would not say whose it is.
        plociai.append(p.js("(()=>{const v=smMesh().verts;let a=1e9,b=-1e9;"
                            "for(let i=0;i<v.length;i+=3){a=Math.min(a,v[i]);b=Math.max(b,v[i]);}return b-a})()"))
    p.shot('Antras modelis tuo pačiu vardu')
    assert versijos[0] != versijos[1]
    assert plociai[1] < 0.7 * plociai[0], plociai
    # The same upload keeps its address after the list is read again, so the
    # browser cache still saves the printer from sending the layers twice.
    p.js("loadFiles()")
    p.wait(800)
    assert p.js("modelStamp('bandymas')") == versijos[1]


def test_vietos_juosta(namai):
    """Po sąrašu rodoma kortelės užimtumo eilutė ir juosta."""
    p = namai
    assert p.visible('#sdUsageBox')
    assert p.text('sdCountsText')
    assert p.js("document.getElementById('sdUsageBar').getBoundingClientRect().width") > 0


def test_eilute_atidaro_perziura(namai):
    """Paspaudus modelio eilutę ji pažymima, peržiūroje jo vardas, sluoksniai, laikas ir derva, o 3D vaizdas nupiešiamas."""
    p = namai
    name = rows(p)[0]
    before = p.page.locator('#printPreviewCard').screenshot()
    p.click(ROW % name)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % name)
    p.until("document.getElementById('modelLayersValue').textContent!=='-'")
    p.wait(2500)
    vals = {k: p.text(k) for k in ('modelLayersValue', 'modelTimeValue', 'modelResinValue')}
    p.shot('Peržiūra: ' + name)
    assert p.js("document.querySelector('#filesList .file.sel')?.dataset.n") == name
    assert all(v and v != '-' for v in vals.values()), vals
    assert changed(before, p.page.locator('#printPreviewCard').screenshot()) > 0.02


def test_kita_eilute_keicia_perziura(namai):
    """Paspaudus kitą eilutę peržiūra persijungia į tą modelį."""
    p = namai
    a, b = rows(p)[:2]
    p.click(ROW % a)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % a)
    p.click(ROW % b)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % b)
    assert p.js("document.querySelector('#filesList .file.sel')?.dataset.n") == b


def test_eilute_klaviatura(namai):
    """Klaviatūra: eilutė pasiekiama fokusu, o Enter ją atidaro kaip paspaudimas."""
    p = namai
    name = rows(p)[1]
    p.page.locator(ROW % name).focus()
    p.key('Enter')
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % name)


def test_veiksmai_po_pele(namai):
    """Sąrašas siauresnis nei ~560 px (kompiuterio lange su dviem kolonomis): užvedus pelę ant
    nepažymėtos eilutės mygtukų nėra, jie atsiranda tik paspaudus eilutę - po vardu, kaip
    telefone (V 2026-12-17: kitaip žymė „Last:“ netelpa)."""
    p = namai
    name = rows(p)[2]
    sel = ROW % name + ' .rowActions button'
    shown = ("[...document.querySelectorAll(%r)].map(b=>b.offsetWidth>0&&getComputedStyle(b).visibility!=='hidden'"
             "&&+getComputedStyle(b).opacity>0.5)" % sel)
    assert p.js("document.getElementById('filesList').getBoundingClientRect().width") < 560
    p.hover(ROW % name)
    assert p.js(shown) == [False, False]
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    assert p.js(shown) == [True, True]
    assert p.js("[...document.querySelectorAll(%r)].map(b=>b.textContent.trim())" % sel) == ['Start', 'Delete']


def test_siauras_langas_be_tarpu(namai):
    """Siaurame kompiuterio lange (iki 520 px, su pele) po nepažymėta eilute nėra tuščios
    juostos: paslėptiems Start ir Delete vieta nelaikoma, nes ten jie stovėtų po vardu."""
    p = namai
    p.page.set_viewport_size({'width': 480, 'height': 1000})
    p.page.mouse.move(1, 1)
    p.wait(500)
    p.page.locator('#filesList').scroll_into_view_if_needed()
    p.shot('Siauras langas')
    gaps = p.js("[...document.querySelectorAll('#filesList .file:not(.sel)')].filter(r=>r.querySelector('.rowActions.hov'))"
                ".map(r=>Math.round(r.getBoundingClientRect().bottom-r.querySelector('.fwrap').getBoundingClientRect().bottom))")
    assert gaps and max(gaps) <= 16, 'tarpai po eilutėmis (px): %s' % gaps


def test_pazymeta_eilute_telpa(namai):
    """Pažymėta eilutė su ilgiausiu vardu, Start ir Delete telpa į sąrašą bet kokio pločio
    lange: neišlenda už krašto ir po slinkties juosta (1.2.1 lange 560-900 px išlįsdavo), o žymė
    „Last:“ matosi visa (1.2.2 ją nukirpdavo)."""
    p = namai
    name = max(rows(p), key=len)
    # The "Last: finished" mark widens the row: give this one a last print, as a real printer would.
    p.js("tmDemo.force.lastPrint={name:%r,result:'finished',at:Math.floor(Date.now()/1000)-72000}" % name)
    p.until("!!document.querySelector(%r)" % ((ROW % name) + ' .lastPill'))
    p.click(ROW % name)
    p.until("document.querySelector('#filesList .file.sel')?.dataset.n===%r" % name)
    blogi, nukirpta = {}, {}
    for w in (420, 480, 520, 560, 600, 640, 700, 760, 820, 900, 1000, 1120, 1200, 1500):
        p.page.set_viewport_size({'width': w, 'height': 1000})
        p.wait(300)
        per = p.js("""(()=>{const l=document.getElementById('filesList'),r=l.querySelector('.file.sel');
          const lr=l.getBoundingClientRect().right,b=[...r.querySelectorAll('button')].filter(x=>x.offsetParent);
          return Math.round(Math.max(r.getBoundingClientRect().right,...b.map(x=>x.getBoundingClientRect().right))-lr)})()""")
        if per > 1:
            blogi[w] = per
        # The mark itself must show in full, not cut by the buttons (1.2.2 cut it at 560-1500 px).
        kirpta = p.js("""(()=>{const m=document.querySelector('#filesList .file.sel .meta');
          return m.scrollWidth-m.clientWidth})()""")
        if kirpta > 1:
            nukirpta[w] = kirpta
        # Names: cut only when the whole row cannot hold them, never to the width of the size line under them.
        vardai = p.js("""[...document.querySelectorAll('#filesList .file')].filter(r=>{const s=r.querySelector('.nm strong');
          return s.scrollWidth>s.clientWidth&&s.getBoundingClientRect().width<r.getBoundingClientRect().width*0.5}).map(r=>r.dataset.n)""")
        if vardai:
            nukirpta[w] = vardai
    p.page.set_viewport_size({'width': 640, 'height': 1000})
    p.wait(400)
    p.js("document.querySelector(%r).scrollIntoView({block:'center'})" % (ROW % name))
    p.shot('Pažymėta eilutė, 640 px', ('#filesList',))
    assert not blogi, 'pažymėta eilutė išlenda už sąrašo (lango plotis: px): %s' % blogi
    assert not nukirpta, 'nukirpta žymė „Last:“ (px) ar vardai (lango plotis): %s' % nukirpta


def test_suskleidimas(namai):
    """SD kortelės rodyklė suskleidžia sąrašą ir vėl jį išskleidžia."""
    p = namai
    p.click('#sdToggle')
    p.wait(500)
    assert p.js("document.getElementById('sdToggle').getAttribute('aria-expanded')") == 'false'
    assert not p.visible('#filesList .file')
    p.click('#sdToggle')
    p.wait(500)
    assert p.visible('#filesList .file')


TRASH_Q = 'Move "%s" to the trash? You can restore it until the trash is emptied.'


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_atsaukiamas(namai):
    """Delete pirma klausia; „Cancel“ palieka modelį sąraše."""
    p = namai
    name = rows(p)[0]
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.delete')
    assert p.question() == TRASH_Q % name
    p.answer('Cancel')
    p.wait(1500)
    assert name not in trash(p)
    assert name in rows(p)


def trash(p):
    return p.js("filesTrash.map(t=>t.name)")


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_i_siuksliadeze(namai):
    """Delete perkelia modelį į šiukšliadėžę iš karto; Restore jį grąžina."""
    p = namai
    name = rows(p)[0]
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("!filesItems.some(i=>i.name===%r)" % name, timeout=10000)
    assert name in trash(p)
    assert 'Trash: 1' in p.js("document.getElementById('sdCountsText').textContent")
    p.click('#sdCountsText a:last-child')
    p.wait(300)
    p.shot('Šiukšliadėžė: ' + name)
    p.click('#sdExtra .sdxRow button')
    p.until("filesItems.some(i=>i.name===%r)" % name, timeout=10000)
    assert name not in trash(p)


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_pilna_kortele(namai):
    """Pilna kortelė: į šiukšliadėžę perkelti nepavyksta, modelis trinamas visam laikui, ir pabaiga
    paskelbiama net tada, kai darbas baigėsi greičiau, nei pultas jį pamatė."""
    p = namai
    name = rows(p)[0]
    p.js("window.DEMO_CARD_FULL=1")      # EXCEPTION: a full card cannot be clicked into being
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("document.getElementById('statusMsg').textContent.includes('Deleted '+shortName(%r))" % name, timeout=15000)
    p.until("!filesItems.some(i=>i.name===%r)" % name, timeout=10000)
    assert name not in trash(p)


@pytest.mark.stendas('empties the trash on the SD card')
def test_siuksliadezes_istustinimas(namai):
    """Empty trash: klausia, rodo eigą, o baigus šiukšliadėžė tuščia."""
    p = namai
    name = rows(p)[0]
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("filesTrashN===1", timeout=10000)
    p.click('#sdCountsText a:last-child')
    p.click('#sdExtra .sdxEmpty')
    assert p.question().startswith('Empty the trash? 1 item')
    p.answer('Empty trash')
    p.wait(1500)
    p.shot('Tuštinama')
    p.until("document.getElementById('statusMsg').textContent.includes('Trash emptied')", timeout=30000)
    assert p.js("filesTrashN") == 0
    assert name not in rows(p)


@pytest.mark.stendas('empties the trash on the SD card')
def test_siuksliadezeje_liko(namai):
    """Ko printeris neįstengia ištrinti, lieka šiukšliadėžėje, ir pultas tai pasako, o ne „Trash emptied“."""
    p = namai
    name = rows(p)[0]
    p.js("window.DEMO_STUCK=1")          # EXCEPTION: a file SdFat cannot delete cannot be clicked into being
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("filesTrashN===1", timeout=10000)
    p.click('#sdCountsText a:last-child')
    p.click('#sdExtra .sdxEmpty')
    p.question()
    p.answer('Empty trash')
    p.until("document.getElementById('statusMsg').textContent.includes('1 item could not be deleted')", timeout=30000)
    assert 'Trash: 1' in p.text('sdCountsText')


def test_paslepti_irasai(namai):
    """„N hidden“ atveria sąrašą su priežastimi; trinti siūloma tik svetimus."""
    p = namai
    p.click('#sdCountsText a:first-child')
    p.wait(300)
    p.shot('Paslėpti įrašai')
    assert p.js("document.querySelectorAll('#sdExtra .sdxRow').length") == 4
    assert p.js("document.querySelectorAll('#sdExtra .sdxRow button.delete').length") == 2


@pytest.mark.stendas('writes a model to the SD card')
@pytest.mark.parametrize('vardas', ['sugadintas', 'sugadintas-ilgai'])
def test_nepavykes_importas(namai, tmp_path, vardas):
    """Printeriui nepavykus išpakuoti failo rašoma „Import failed“, ne „Unpacked“ ir ne amžinas „Uploading“ -
    ir kai darbas baigiasi iškart, ir kai pultas spėja jį pamatyti."""
    p = namai
    blogas = tmp_path / (vardas + '.zip')
    blogas.write_bytes(b'not a zip ' * 300)
    for _ in range(2):      # a second failure of the same file must be announced too
        p.page.set_input_files('#uploadFile', str(blogas))      # EXCEPTION: see test_ikelimas
        p.until("document.getElementById('statusMsg').textContent.includes('Uploading')")
        if 'ilgai' in vardas:
            p.until("document.getElementById('statusMsg').textContent.includes('Unpacking')")
        p.until("document.getElementById('statusMsg').textContent.includes('Import failed: sugadintas')", timeout=20000)
        p.shot('Nepavykęs importas')
    assert vardas not in rows(p)
    assert not p.js("uiBusy()")


@pytest.mark.stendas('writes a model to the SD card')
def test_labai_greitas_importas(namai, tmp_path):
    """Išpakavimas baigėsi greičiau, nei pultas spėjo jį pamatyti: vis tiek rašoma „Unpacked“, „Uploading“ nekabo."""
    from modeliai import sl1
    p = namai
    p.page.set_input_files('#uploadFile', str(sl1(tmp_path / 'greitas.sl1', layers=5)))      # EXCEPTION: see test_ikelimas
    p.until("document.getElementById('statusMsg').textContent.includes('Unpacked greitas')", timeout=20000)


@pytest.mark.stendas('writes a model to the SD card')
def test_ikelimas(namai, modeliai):
    """SL1 failo įkėlimas: eiga, „Upload complete“, ir modelis atsiranda SD sąraše."""
    p = namai
    # EXCEPTION: the OS file dialog cannot be driven; the file goes to the
    # <input type=file> the Upload button opens, with the same change event.
    p.page.set_input_files('#uploadFile', str(modeliai['sl1']))
    p.wait(1200)
    p.shot('Įkeliama')
    p.until("document.getElementById('uploadHint').textContent.includes('complete')", timeout=40000)
    p.until("filesItems.some(i=>i.name==='bandymas')", timeout=20000)
    p.shot('Įkelta')


def test_paskutinis_spaudinys(namai):
    """SD-last: prie paskutinio spausdinto modelio - žymė, kaip spaudinys baigėsi."""
    p = namai
    name = rows(p)[0]
    p.js("statusData.lastPrint={name:%r,result:'power',at:Math.round(Date.now()/1000)-7200};renderFiles();0" % name)
    p.wait(300)
    p.shot('Paskutinis spaudinys: ' + name)
    assert p.js("document.querySelector('#filesList .file .lastPill').textContent") == 'Last: power cut · 2h ago'
    assert p.js("document.querySelectorAll('#filesList .lastPill').length") == 1


def test_puslapiai_nemirga_pazymejus(namai):
    """Kompiuterio lange su dviem kolonomis pažymėta eilutė (mygtukai po vardu) nekeičia,
    kiek eilučių telpa puslapyje: einant Next / Prev sąrašas nepersipiešinėja be pabaigos
    (1.2.3 mirgėdavo tarp 5 ir 3 eilučių kas kelias ms)."""
    p = namai
    p.page.set_viewport_size({'width': 1444, 'height': 711})
    p.wait(800)
    p.js("""(()=>{window.__pg=0;let last='';const l=document.getElementById('filesList');
      new MutationObserver(()=>{const s=l.querySelectorAll('.file').length+'|'+(l.querySelector('.pager')||{}).textContent;
        if(s!==last){last=s;window.__pg++;}}).observe(l,{childList:true,subtree:true});return 0})()""")
    p.click('#filesList .file')
    p.wait(1500)
    for mygtukas in ('Next', 'Prev', 'Next'):
        if not p.js("!![...document.querySelectorAll('#filesList .pager button,#filesList .pager a')].find(b=>b.textContent.includes(%r)&&!b.disabled)" % mygtukas):
            continue
        p.js("[...document.querySelectorAll('#filesList .pager button,#filesList .pager a')].find(b=>b.textContent.includes(%r)).click()" % mygtukas)
        p.wait(1500)
    p.shot('Po Next / Prev', ('#sdSection',))
    kartai = p.js("window.__pg")
    assert kartai <= 12, 'sąrašas persipiešė %s kartų per 3 paspaudimus' % kartai


def test_pasirinkus_eiluciu_nemazeja(namai):
    """Kompiuterio lange pasirinkus modelį puslapyje lieka tiek pat eilučių, ir kitame puslapyje
    taip pat, o kortelė neišlenda žemiau kairiojo stulpelio (nuo 1.2.4 likdavo 4 vietoj 5)."""
    p = namai
    p.page.set_viewport_size({'width': 1650, 'height': 1100})
    # EXCEPTION: the fake card holds few models, so the list is filled up in the page.
    p.js("""(()=>{const b=filesItems.filter(x=>x.type==='model');
      for(let i=0;filesItems.length<48;i++)filesItems.push({...b[i%b.length],name:'Model_'+i});renderFiles();return 0})()""")
    p.wait(900)
    eiles = "document.querySelectorAll('#filesList .file').length"
    pries = p.js(eiles)
    p.click('#filesList .file:nth-child(3)')
    p.wait(2500)
    p.shot('Pasirinktas modelis', ('#sdSection',))
    assert p.js(eiles) == pries >= 6   # 6 or 7, depending on the machine's fonts
    # Prev / Next sits at the bottom, right above the usage line, on every page.
    juosta = """(()=>{const b=e=>e.getBoundingClientRect();
      return b(document.getElementById('sdUsageBox')).top-b(document.querySelector('#filesList .pager')).bottom})()"""
    assert 0 <= p.js(juosta) <= 6
    assert p.js("""(()=>{const b=e=>e.getBoundingClientRect().bottom;
      const k=[...document.getElementById('homeLeft').children].filter(e=>e.getClientRects().length).pop();
      return b(document.getElementById('sdSection'))-b(k)})()""") <= 1
    p.js("filesNav(1)")
    p.wait(900)
    p.shot('Kitas puslapis', ('#sdSection',))
    assert p.js(eiles) == pries
    assert 0 <= p.js(juosta) <= 6
    # No selected row here, so no room is kept for its buttons: less than one row stays empty.
    assert p.js("""(()=>{const l=document.getElementById('filesList'),b=e=>e.getBoundingClientRect(),e=[...l.querySelectorAll('.file')];
      return b(l.querySelector('.pager')).top-b(e.pop()).bottom<b(e[1]).height})()""")


def test_renkantis_kita_modeli_vieni_mygtukai(namai):
    """Kol pelės mygtukas nuspaustas ant kitos eilutės, „Start“ / „Delete“ matosi tik vienoje
    eilutėje, o kortelės aukštis nesikeičia (anksčiau akimirką matėsi dviejose)."""
    p = namai
    p.page.set_viewport_size({'width': 1650, 'height': 1100})
    # EXCEPTION: the fake card holds few models, so the list is filled up in the page.
    p.js("""(()=>{const b=filesItems.filter(x=>x.type==='model');
      for(let i=0;filesItems.length<48;i++)filesItems.push({...b[i%b.length],name:'Model_'+i});renderFiles();return 0})()""")
    p.wait(900)
    p.click('#filesList .file:nth-child(2)')
    p.wait(1200)
    busena = """(()=>[[...document.querySelectorAll('#filesList .rowActions')].filter(e=>e.offsetWidth&&getComputedStyle(e).visibility!=='hidden').length,
      Math.round(document.getElementById('sdSection').getBoundingClientRect().height)])()"""
    pries = p.js(busena)
    assert pries[0] == 1
    d = p.page.locator('#filesList .file').nth(3).locator('.fwrap').bounding_box()
    p.page.mouse.move(d['x'] + 60, d['y'] + 12)
    p.page.mouse.down()
    p.wait(200)
    laikant = p.js(busena)
    p.page.mouse.up()
    p.wait(1200)
    assert laikant == pries
    assert p.js(busena) == pries


@pytest.mark.parametrize('lieka', [1, 2])
def test_paskutinis_puslapis_nemirga(namai, lieka):
    """Paskutiniame puslapyje, kur tik vienas ar du modeliai, pasirinkus modelį sąrašas
    nepersipiešinėja be pabaigos: eilutės aukštis neimamas iš aukštesnės pasirinktos eilutės."""
    p = namai
    p.page.set_viewport_size({'width': 1650, 'height': 1100})
    # EXCEPTION: the page's own list is resized to leave one or two models on the last page.
    # Rows per page depend on the machine's fonts, so they are read from the page.
    sarasas = """(()=>{const b=filesItems.filter(x=>x.type==='model');filesItems.length=0;
      for(let i=0;i<%d;i++)filesItems.push({...b[i%%b.length],name:'Model_'+(10+i)});filesPage=0;renderFiles();return 0})()"""
    p.js(sarasas % 48)
    p.wait(900)
    p.js(sarasas % (2 * p.js("FILES_PER_PAGE") + lieka))
    p.wait(900)
    p.js("filesNav(1)")
    p.js("filesNav(1)")
    p.wait(500)
    assert p.js("document.querySelectorAll('#filesList .file').length") == lieka
    p.js("""(()=>{window.__pg=0;new MutationObserver(()=>window.__pg++)
      .observe(document.getElementById('filesList'),{childList:true});return 0})()""")
    p.click('#filesList .file')
    p.wait(2500)
    kartai = p.js("window.__pg")
    assert kartai <= 12, 'sąrašas persipiešė %s kartų' % kartai
    assert p.js("document.querySelectorAll('#filesList .file').length") == lieka


def test_klaviatura_nemirga(namai):
    """Klaviatūra atsistojus ant eilutės (jos mygtukai atsiranda ir ji paaukštėja) sąrašas
    nepersipiešinėja be pabaigos."""
    p = namai
    p.page.set_viewport_size({'width': 1650, 'height': 1100})
    # EXCEPTION: the fake card holds few models, so the page's own list is filled up.
    p.js("""(()=>{const b=filesItems.filter(x=>x.type==='model');filesItems.length=0;
      for(let i=0;i<48;i++)filesItems.push({...b[i%b.length],name:'Model_'+(10+i)});filesPage=0;renderFiles();return 0})()""")
    p.wait(900)
    p.js("filesNav(1)")
    p.js("filesNav(1)")
    p.wait(500)
    p.js("""(()=>{window.__pg=0;new MutationObserver(()=>window.__pg++)
      .observe(document.getElementById('filesList'),{childList:true});
      const e=document.querySelectorAll('#filesList .file')[1];
      (e.matches('[tabindex]')?e:e.querySelector('[tabindex],button,a')).focus();
      sdFitRows();return 0})()""")
    p.wait(2000)
    assert p.js("!!document.querySelector('#filesList .file:focus-within')")
    kartai = p.js("window.__pg")
    assert kartai <= 12, 'sąrašas persipiešė %s kartų' % kartai


def test_kortele_pametusi_kontakta(namai):
    """Printeriui pranešus, kad SD kortelė buvo pametusi kontaktą, viršuje lieka perspėjimas, kol
    paspaudžiama „OK“; tas pats dingimas po perkrovimo neberodomas, o naujas - vėl."""
    p = namai
    assert not p.visible('#sdBanner')
    # EXCEPTION: a card cannot be made to lose contact from the page, so the loss is
    # written into the printer's own status answers.
    p.js("""(()=>{window.__lost=61001;const f=window.fetch;window.fetch=async(u,o)=>{const r=await f(u,o);
      if(!String(u&&u.url||u).includes('/api/status'))return r;
      return new Response(JSON.stringify({...await r.json(),sdLostAt:__lost,...(window.__gone?{sdReady:false,sdText:'Missing'}:{})}),{status:r.status,headers:{'Content-Type':'application/json'}})};return 0})()""")
    p.until("!document.getElementById('sdBanner').classList.contains('hidden')")
    p.shot('Kortelė buvo pametusi kontaktą', ('#sdBanner',))
    a, b = (p.page.locator(x).bounding_box() for x in ('#sdBanner strong', '#sdBannerOk'))
    assert b['x'] > a['x'] + a['width']         # wide window: the button stands beside the text
    p.click('#sdBannerOk')
    assert not p.visible('#sdBanner')
    p.wait(2500)                                # the next status still carries the same loss
    assert not p.visible('#sdBanner')
    p.js("__lost=95003")
    p.until("!document.getElementById('sdBanner').classList.contains('hidden')")
    p.js("window.__gone=1")                     # gone again: "connected again" would be a lie
    p.until("document.getElementById('sdBanner').classList.contains('hidden')")
