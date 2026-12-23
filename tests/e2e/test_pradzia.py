"""Home view: the state tiles, the resin picker, Set VAT full, Dry run, the
Getting started guide and the help dialogs."""
import pytest

WRITES = 'changes the printer (resin, vat, dry run)'


def test_busena_uzpildyta(namai):
    """Pradžios laukeliai užpildyti: būsena, SD kortelė, likusi derva, pasirinkta derva."""
    p = namai
    vals = {k: p.text(k) for k in ('stateValue', 'sdValue', 'vatValue', 'homeResinName')}
    p.shot('Pradžia')
    assert all(v and v != '-' for v in vals.values()), vals
    assert vals['stateValue'] == p.js("statusData.state")


def test_dervos_langas_uzsidaro(namai):
    """Dervos langas atsidaro su dervų sąrašu ir užsidaro mygtuku Close bei paspaudus šalia jo, nieko nepakeitęs."""
    p = namai
    before = p.text('homeResinName')
    p.click('#homeResinButton')
    p.wait(400)
    assert p.visible('#resinModal')
    assert p.js("document.querySelectorAll('#resinModalList .rbMain').length") >= 2
    p.shot('Dervos langas')
    p.click('#resinModalClose')
    p.wait(300)
    assert not p.visible('#resinModal')
    p.click('#homeResinButton')
    p.wait(400)
    p.page.mouse.click(5, 5)        # the dimmed area around the dialog
    p.wait(300)
    assert not p.visible('#resinModal')
    assert p.text('homeResinName') == before


@pytest.mark.stendas(WRITES)
def test_derva_pasirenkama(namai):
    """Pasirinkus kitą dervą langas užsidaro, o pradžioje rodoma nauja derva."""
    p = namai
    p.click('#homeResinButton')
    p.wait(400)
    rows = p.js("[...document.querySelectorAll('#resinModalList .rbMain')].map(b=>b.className.includes('on'))")
    pick = rows.index(False) + 1
    name = p.js("document.querySelectorAll('#resinModalList .rbMain')[%d].firstChild.textContent.trim()" % (pick - 1))
    p.click('#resinModalList .rbRow:nth-child(%d) .rbMain' % pick)
    p.until("document.getElementById('homeResinName').textContent.includes(%r)" % name)
    assert not p.visible('#resinModal')
    p.shot('Pasirinkta: ' + name)
    p.click('#homeResinButton')                              # the drop says which one is in the vat, and picks another
    p.wait(400)
    drop = lambda: p.js("[...document.querySelectorAll('#resinModalList .rbRow')].map(r=>!!r.querySelector('.rzVat.on'))")
    on = lambda: p.js("[...document.querySelectorAll('#resinModalList .rbMain')].map(b=>b.className.includes('on'))")
    assert drop() == on() and sum(drop()) == 1 and '✓' not in p.js("document.querySelector('#resinModalList .rbMain.on').firstChild.textContent")
    p.js("resinRows[0].buyUrl='https://shop.test/x';renderResinModal();document.querySelector('.rbMain .buy a').addEventListener('click',e=>e.preventDefault())")
    was = p.js('resinSel')
    p.click('.rbMain .buy a')                                # the shop link does not pick the resin
    assert p.js('resinSel') == was and p.visible('#resinModal') and p.visible('#resinModalNote')
    other = p.js("document.querySelector('#resinModalList [data-a^=\"use:\"]').dataset.a.slice(4)")
    p.click('#resinModalList [data-a^="use:"]')
    p.until("resinSel===%r" % other)
    assert not p.visible('#resinModal')


@pytest.mark.stendas(WRITES)
def test_vat_full_klausia(namai):
    """„Set VAT full“ pirma klausia; „No“ uždaro klausimą be klaidos, „Yes“ - irgi."""
    p = namai
    for ans in ('No', 'Yes'):
        p.click('#vatRefillButton')
        assert p.question() == 'VAT filled full?'
        p.answer(ans)
        assert not p.visible('#confirmModal')
    p.wait(800)
    assert 'error' not in p.text('statusMsg').lower()


@pytest.mark.stendas(WRITES)
def test_dry_run_ijungia(namai):
    """„Dry run“ įjungiamas be klausimo: mygtukas pažymimas įjungtu, viršuje atsiranda juosta."""
    p = namai
    p.click('#dryRunToggle')
    p.until("document.getElementById('dryRunToggle').dataset.on==='1'")
    p.until("!document.getElementById('dryRunBanner').classList.contains('hidden')")
    p.shot('Dry run: on')


@pytest.mark.stendas(WRITES)
def test_dry_run_isjungimas_klausia(namai):
    """Išjungiant „Dry run“ klausiama; „Cancel“ palieka įjungtą, „OK“ išjungia ir juosta dingsta."""
    p = namai
    p.click('#dryRunToggle')
    p.until("!document.getElementById('dryRunBanner').classList.contains('hidden')")
    p.click('#dryRunToggle')
    assert p.question().startswith('Disable dry run?')
    p.answer('Cancel')
    p.wait(800)
    assert p.js("document.getElementById('dryRunToggle').dataset.on") == '1'
    p.click('#dryRunToggle')
    p.question()
    p.answer('OK')
    p.until("document.getElementById('dryRunBanner').classList.contains('hidden')")
    assert not p.js("document.getElementById('dryRunToggle').dataset.on")


@pytest.mark.stendas('remembers the choice in this browser')
def test_gidas_paslepiamas(namai):
    """„Hide this guide“ paslepia „Getting started“ kortelę, ir ji neatsiranda perkrovus puslapį."""
    p = namai
    assert p.visible('#gsCard')
    p.click('#gsHide')
    p.wait(400)
    assert not p.visible('#gsCard')
    p.page.reload()
    p.home_ready()
    assert not p.visible('#gsCard')


@pytest.mark.parametrize('key,where', [('layer', 'print'), ('web', 'network'), ('backup', 'backup')],
                         ids=['sluoksnio aukštis', 'web control', 'atsarginė kopija'])
def test_pagalbos_langas(namai, key, where):
    """Klaustukas „?“ prie nustatymo atidaro pagalbos langą su tekstu, Close jį uždaro."""
    p = namai
    p.click('#configViewButton')
    p.click("#cfgNav a[data-pane='%s']" % where)
    p.wait(400)
    p.click(".qHelp[data-help='%s']" % key)
    p.wait(300)
    assert p.visible('#helpModal')
    assert len(p.text('helpBody')) > 40
    p.shot('Pagalba: ' + key)
    p.click('#helpClose')
    p.wait(300)
    assert not p.visible('#helpModal')
