"""Moving around the dashboard: the top menu, the logo, the Settings sections,
the keyboard. Reads only, so every case also runs on the live printer."""
import pytest

VIEWS = {'homeViewButton': 'homeView', 'configViewButton': 'configView', 'statsViewButton': 'statsView'}
PANES = ['print', 'network', 'notif', 'display', 'backup', 'update', 'about']


def only_view(p, shown):
    """Exactly one of the three views is on screen."""
    return {v: p.visible('#' + v) for v in VIEWS.values()} == {v: v == shown for v in VIEWS.values()}


def test_meniu_perjungia_vaizdus(namai):
    """Viršutinis meniu: Settings, Statistics ir Dashboard atidaro savo vaizdą, o kiti du dingsta; paspaustas mygtukas pažymimas."""
    p = namai
    for btn in ('configViewButton', 'statsViewButton', 'homeViewButton'):
        p.click('#' + btn)
        p.wait(500)
        assert only_view(p, VIEWS[btn]), btn
        assert p.js("document.getElementById(%r).classList.contains('active')" % btn), btn
        p.shot(p.text(btn))


def test_logotipas_grazina_pradzia(namai):
    """Paspaudus logotipą iš nustatymų grįžtama į pradžią."""
    p = namai
    p.click('#configViewButton')
    p.wait(400)
    p.click('#brandHome')
    p.wait(500)
    assert only_view(p, 'homeView')


@pytest.mark.parametrize('pane', PANES)
def test_nustatymu_skiltis(namai, pane):
    """Nustatymų meniu punktas atidaro tik savo skiltį."""
    p = namai
    p.click('#configViewButton')
    p.wait(400)
    p.click("#cfgNav a[data-pane='%s']" % pane)
    p.wait(400)
    shown = [x for x in PANES if p.visible('#pane-' + x)]
    assert shown == [pane]
    assert p.js("document.querySelector(\"#cfgNav a[data-pane='%s']\").classList.contains('on')" % pane)
    p.shot('Settings: ' + pane, ('#configView',))


def test_meniu_klaviatura(namai):
    """Klaviatūra: Tab nuo Dashboard eina meniu mygtukais iki Settings, o Enter jį atidaro."""
    p = namai
    p.page.locator('#homeViewButton').focus()
    seen = []
    # Connect stands between them only when it is set up (live printer), so up to 3 steps.
    for _ in range(3):
        p.key('Tab')
        seen.append(p.js("document.activeElement.id"))
        assert seen[-1].endswith('ViewButton'), seen
        if seen[-1] == 'configViewButton':
            break
    assert seen[-1] == 'configViewButton', seen
    p.key('Enter')
    p.wait(400)
    assert only_view(p, 'configView')


def test_statistika_uzpildyta(namai):
    """Statistics vaizde visi pagrindiniai skaičiai užpildyti (ne „-“)."""
    p = namai
    p.click('#statsViewButton')
    p.wait(1000)
    vals = {k: p.text(k) for k in ('abLifetime', 'abUvLed', 'wifiValue', 'ipValue')}
    p.shot('Statistics', ('#statsView',))
    assert all(v and v != '-' for v in vals.values()), vals


def test_apie_rodo_versija(namai):
    """About skiltis rodo tą pačią firmware versiją, kurią praneša printeris."""
    p = namai
    p.click('#configViewButton')
    p.click("#cfgNav a[data-pane='about']")
    p.wait(500)
    assert p.text('abVersion') == p.js("statusData.firmwareVersion")
