"""What every control of the dashboard shows in one printer state: read the same way for the state table
(scripts/dev/busenu_lentele.py) and for the test that checks it (test_busenos.py).

A button reads '-' (not shown), 'grey' (disabled) or 'on', 'orange' when it is the main one (not .secondary),
with its label where the label changes. A banner reads 'yes' / 'no'. A card of the right column reads 'open' /
'folded', with 'locked' when its header cannot open it. An SD row reads 'free' / 'locked'. Save config of the
Settings view is read without opening the view: only whether it can be pressed. The message is the
snackbar text, digits as N.
"""

ELEMENTS = [
    ('state', 'State'), ('resumeBn', 'Resume banner'), ('webBn', 'Web control banner'), ('dryBn', 'Dry run banner'),
    ('resin', 'Resin'), ('vat', 'Set VAT full'), ('dry', 'Dry run'), ('pause', 'Pause'), ('resume', 'Resume'),
    ('stop', 'Stop'), ('sd', 'SD card'), ('row', 'SD row'), ('start', 'Row Start'), ('upload', 'Upload'),
    ('slicer', 'Slicer card'), ('save', 'Save config'), ('msg', 'Message'),
]

READ = r"""(()=>{
const $=id=>document.getElementById(id);
const lab=e=>(e.textContent||'').replace(/\s+/g,' ').trim();
const shown=e=>!!e&&!e.closest('.hidden')&&getComputedStyle(e).display!=='none'&&e.getClientRects().length>0;
const btn=(e,withLabel,any)=>{if(!e||(!any&&!shown(e)))return'-';let v=e.disabled?'grey':'on';
  if(!e.disabled&&e.classList.contains('button')&&!e.classList.contains('secondary'))v+=' orange';
  return withLabel?v+' "'+lab(e)+'"':v};
const bn=id=>shown($(id))?'yes':'no';
const card=(id,tog)=>{const c=$(id),t=$(tog);if(!c||!shown(c))return'-';
  let v=c.classList.contains('printFold')||(t&&t.getAttribute('aria-expanded')==='false')?'folded':'open';
  if(t&&t.disabled)v+=' locked';return v};
const r=document.querySelector('#filesList .file[data-n]');
return{state:lab($('stateValue')).replace(/ · \d+s$/,' · Ns'),
  resumeBn:bn('resumeBanner'),webBn:bn('webControlBanner'),dryBn:bn('dryRunBanner'),
  resin:btn($('homeResinButton')),vat:btn($('vatRefillButton')),dry:btn($('dryRunToggle'),1),
  pause:btn($('pauseButton')),resume:btn($('resumeButton')),stop:btn($('stopButton')),
  sd:card('sdSection','sdToggle'),row:r?(r.classList.contains('locked')?'locked':'free'):'-',
  start:r?btn(r.querySelector('button.small'),0,1):'-',
  upload:btn($('uploadButton')),slicer:card('slicerCard','slicerToggle'),save:btn($('configSaveButton'),0,1),
  msg:shown($('statusMsg'))&&lab($('statusMsg'))?lab($('statusMsg')).replace(/\d+/g,'N'):'-'}
})()"""


def read(p):
    return p.js(READ)
