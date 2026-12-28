/* ---------- GUIDE ----------
   One text for the whole guide and for every "?": id = the test. p = paragraphs, how = steps,
   see = [what you see, what it means], w = when, t = how long, u = where it goes. */
const GINTRO=[
 ['What the wizard does','It finds the exposure time of your resin, checks what the resin can and cannot do, and turns the result into a profile on the printer. You print small test parts and answer questions about them. The wizard works out the next number from your answers.'],
 ['What you need','The printer with a clean, level plate, the resin, whatever you normally wash and cure with, gloves and a bright lamp. A kitchen scale that shows 0.1 g is useful but not required.'],
 ['How long it takes','Stage 1 is about 9 to 11 hours of printing, most of it without you. You can stop after any print: the answers are saved. The other stages add a few hours, and some tests need a day of rest before you bend the part.'],
 ['Why this order','Every test uses the numbers found before it. A wrong first layer spoils a cube, and a wrong time spoils everything after it, so the basics come first and the long, detailed print comes last.'],
 ['What you may skip','Tests with the Include box are optional. Which ones are ticked depends on the resin type. Skipping one never breaks the profile: the usual value stays and the result says that it was not tested.']];
const GSTAGE={1:['Time','Finds the two numbers every resin needs: the first layers and the layer time.'],2:['Fine detail','Shows how small a slot or a beam can be.'],3:['Material','Shows how the cured resin behaves: does it bend, snap, spring back or turn yellow.'],4:['Finale','Optional prints for thicker layers and for complex models.']};
const GUIDE=[
{id:'strip',e:1,n:'Strips',w:'Always, unless you picked a resin that already has a time',t:'about 1 min',
 p:['Resins need very different times, so the wizard needs a rough starting point. The printer lights 8 strips, each one longer than the last, straight onto the film. The first strip that is whole shows where curing begins.','This is not the final time. A real part also has to hold on to the layer below and survive being pulled off the film, which a strip does not show.'],
 how:['Take the plate off and pour resin in','Run the test from the printer menu, it needs no model','Rinse the film with the strips and count the holes: strip no. 3 has 3 holes'],
 see:[['The first whole, clean strip','Pick this one. The cubes start two strips below it, on the short side.'],['Crooked or patchy strips','Too short, do not count them.']],
 u:'The starting time of the first cube.'},
{id:'base',e:1,n:'First layers',w:'Always, unless you picked a resin that already has a time',t:'about 1 h each, usually 2-4 prints',
 p:['The first layers get much more light than the rest, so that the part holds on to the plate. Too little and it falls off during the print. More than enough only costs a scraper or a can of cold air, and fills in small holes at the bottom.','It comes before the cubes, because a part that falls off says nothing about the layer time.','So the test looks for the shortest time at which the pads still hold tight, and keeps one step of margin. Two pads, 9 and 6 mm, with a handle you push sideways: the smaller one gives way first, and when it goes with almost no push, the edge is near.'],
 how:['Take the plate out and push each handle sideways, at the top, with one finger: first the 6 mm, then the 9 mm','A pad that holds needs a push, then snaps off. One that goes with almost no push holds too weakly','Take off whatever is left with a scraper: how hard that is does not matter'],
 see:[['Both needed a push','Shorter: -30%, until a pad holds too weakly.'],['A pad went with almost no push','The time before it is the answer. On the first print: longer, +40%.'],['The 6 mm pad needed less push than at the time before','You choose: that time before, or this one if it is good enough.'],['A pad fell off during the print','The same, and on the first print +80%. Check that the plate is level and clean.'],['The 9 mm pad went easily, the 6 mm one held','The time is not to blame: level and clean the plate.']],
 u:'The first layers of every later print and of the profile.'},
{id:'rest',e:1,n:'Wait',w:'Only for thick resin: tick "Thick resin" when you add it',t:'about 45 min, one or two prints',
 p:['After each layer the plate comes down and squeezes the resin out of the gap. Thin resin settles at once. Thick resin, the kind that pours like honey, may still be moving when the light comes on, mostly under large areas. The sides of big parts then come out rough.','It comes before the cubes, because rough sides look like a wrong layer time.'],
 how:['Wash and dry both pieces','Look along the straight sides and the S-shaped cut against a light, or run a fingernail up them. The top and the lowest millimetre do not matter here'],
 see:[['Smooth sides','No wait needed.'],['Horizontal waves or steps','One more print, with a 1 s wait.'],['Fine upright lines on the curves','Screen pixels, not the wait.'],['Still waves with 1 s','The wait is not the reason, it stays at 0 s.']],
 u:'The wait in every later print and in the profile. Each second adds about 7 min to a 20 mm tall part.'},
{id:'time',e:1,n:'Time',w:'Always',t:'2 h each, usually 3-4 cubes',
 p:['This is the main test. The cube has channels inside and supports at the bottom, so one part shows both mistakes: too much light fills the channels, too little bends the bottom at the supports.','The wizard goes shorter, cube by cube, until the bottom starts to bend. The best time is the shortest one that still keeps the bottom flat.'],
 how:['Wash and dry the cube, judge it before curing','Look right through it: are the channels open','Look from the side at the half that had supports'],
 see:[['Channels filled in, bottom flat','Too long: shorter.'],['Bottom bent','Too short: longer, or back to the last flat cube.'],['Channels open, bottom flat','Found.'],['Channels filled in and bottom bent','Not about time. Check the resin, the film, the room temperature and the washing.']],
 u:'The layer time of the profile and of every later print.'},
{id:'town',e:1,n:'Fine details',w:'Always',t:'about 1 h 30 min',
 p:['The cube is solid, real models have thin parts. This part has thin posts, ridges, slots and low openings, so it checks that the time found also works for thin shapes. In a clear resin it is printed lifted on supports, in the rest flat on the plate. AmeraLabs Town can be printed in its place.'],
 how:['Wash and dry it, judge it before curing','Look at the thin parts first, then at the openings, from the front and from the back. Every row ends thinner than the screen can print: up to 0.26 mm missing or closed is normal','Feel it before curing: does it hold its shape'],
 see:[['Only the smallest things missing, firm','The time is confirmed.'],['Thin parts of 0.38 mm and up missing or bent','Too short: half a step longer, then Fine details again.'],['Openings of 0.38 mm and up closed','Too long: accept it or try half a step shorter. If the part is also too soft, this is the limit of the resin.'],['All there, but too soft','It works. Accept it, or try half a step longer for a firmer part.'],['Two prints and neither is perfect','The wizard shows them side by side and you choose.']],
 u:'Confirms the layer time. With a scale it is also the first of two prints that measure resin use.'},
{id:'fine',e:2,n:'Fine cube',w:'Suggested for standard and water-washable resin, not for rubber',t:'about 1 h 50 min',
 p:['Very thin beams can be printed well and still crack later, while washing or drying. This cube shows at which moment that happens, so you know what to change.'],
 how:['Look at it right after taking it off','Wash it the same way as the big cube, and look again','Look once more when it is dry'],
 see:[['Intact to the end','Good for very thin parts.'],['Broken right off the plate','This resin is not for parts this thin.'],['Cracked after washing','The time is right, wash shorter.'],['Cracked after drying','The time is right, drying is the problem.']],
 u:'A note in the result. The time does not change.'},
{id:'det',e:2,n:'Detail plate',w:'Suggested for standard and tough resin',t:'print time not known yet',
 p:['It gives you two numbers for your own models: the narrowest slot that stays open and the thinnest beam that flexes without breaking.'],
 how:['Wash it and hold it against a lamp: which slots are open','Cure for 5 min','Bend each hook about 1 mm with a finger and let go'],
 see:[['Narrowest open slot','Gaps in your models should be at least this wide.'],['Thinnest beam that flexes','Clips and hooks should be at least this thick.']],
 u:'Numbers in the result. With a scale it is the second print that measures resin use.'},
{id:'walls',e:2,n:'Thin walls',w:'Only for rubber',t:'print time not known yet',
 p:['Soft resin swells while it is washed, and thin walls bend. This test shows how thin a wall can be and still stay straight.'],
 how:['Look at it right after taking it off','Wash it briefly and look again','Look once more when it is dry'],
 see:[['The thinnest straight wall','Make the walls of your models at least this thick.'],['All walls bent','Wash shorter.']],
 u:'A number in the result.'},
{id:'bend',e:3,n:'Bending',w:'Suggested for every type',t:'about 1 h 45 min and a day of rest',
 p:['It tells what kind of material you have: brittle, flexible or tough. The strips have different thicknesses, so the answer is a number and not a feeling.','The day of rest matters: a freshly cured strip does not bend the way it will tomorrow.'],
 how:['Wash and dry it','Cure for 5 min','Let it rest for a day','Bend each strip along the angle scale next to it. Rubber: fold it by 180° and let go'],
 see:[['The thickest strip that survives','The higher the number, the tougher the resin.'],['Even the thinnest one breaks','Brittle: fine for figures, not for parts that bend.']],
 u:'A note in the result.'},
{id:'clip',e:3,n:'Clip',w:'Only for tough resin',t:'print time not known yet, and a day of rest',
 p:['One bend is not the same as daily use. A clip that snaps on and off 10 times shows whether the resin gets tired.'],
 how:['Wash, dry, cure for 5 min and let it rest for a day','Snap the clip onto the rod and off, 10 times'],
 see:[['10 times and still holds','Good for parts you use every day.'],['Cracks or gets loose','Only for parts that bend rarely.']],
 u:'A note in the result.'},
{id:'pull',e:3,n:'Stretching',w:'Only for rubber',t:'print time not known yet, and a day of rest',
 p:['Rubber that got too little or too much light stays stretched or tears. This is the quickest way to see whether the time and the curing suit it.'],
 how:['Wash, dry, cure for 5 min and let it rest for a day','Stretch it until the gap between the grooves grows from 10 to 20 mm, and let go'],
 see:[['Back to 10 mm','Time and curing are right.'],['Stayed longer','Change the curing and repeat.'],['It tore','Change the time or the curing and repeat.']],
 u:'A note in the result.'},
{id:'steps',e:3,n:'Clear steps',w:'Only for clear resin',t:'about 50 min',
 p:['Clear resin looks clear only up to some thickness, and it may turn yellow. The steps show both, and the wizard lists two dates to look again, after 7 and 30 days.'],
 how:['Wash it and let it dry, do not cure it yet','Lay it on white paper with small print and look through each step','Photograph it on that paper'],
 see:[['The thickest step you can read through','Thicker parts of this resin will look cloudy.'],['The first step that looks yellow','Keep clear parts thinner than this.']],
 u:'A note in the result. Print it again with another time to compare.'},
{id:'tall',e:4,n:'Fine details at 0.10 mm',w:'Suggested for clear resin, optional for the rest',t:'about 1 h',
 p:['With 0.10 mm layers a print takes about half the time. The wizard works out their layer time from the one you found: 1.35 times longer. This print checks whether that is right for your resin.'],
 how:['Wash and dry it, judge it before curing'],
 see:[['Looks well','The 0.10 mm profile is marked as checked.'],['Thin parts broke','Needs more time, the wizard adds some.'],['Came off the plate','Says nothing about the time, repeat.']],
 u:'The second profile, for 0.10 mm layers.'},
{id:'grey',e:4,n:'Grey edges',w:'Comes with Complex figure, you can untick it',t:'about 17 min',
 p:['Slicers draw grey pixels on the edges to make them smoother. Weak grey does not cure fully, it only leaves soft resin on the surface. The printer can leave out every pixel darker than a limit, and this test finds that limit for your resin.','It only matters for small, detailed models. Without the test the profile keeps the recommended value, 144.'],
 how:['Count the columns that grew in the top row','Count the bars of full width in the bottom row, this is the one that decides'],
 see:[['The last bar of full width','Darker pixels than this one will not be drawn.'],['The label says no grey pixels','Tick the box and skip the print.']],
 u:'The grey threshold of the profile.'},
{id:'mini',e:4,n:'Complex figure',w:'Optional, not for rubber',t:'4-5 h',
 p:['Test parts show one thing at a time. A figure with faces and thin places shows how everything works together, and a photo of it says more than a table. The wizard suggests an easier or a harder one from your results.'],
 how:['Wash and dry it','Look at the thin places and the faces','Photograph it: a good figure becomes the cover of this resin'],
 see:[['Good enough to show','It becomes the cover of the result.'],['It failed','Try an easier one. The profile stays as it is.']],
 u:'The photo of the result.'}];
const GWEIGH={id:'weigh',n:'Weighing the resin',
 p:['The printer counts only the volume of the model. Some resin also stays on the part, on the plate and on the film, so a real print takes more. Two weighed prints of different size teach the printer how much more.'],
 how:['Before Fine details fill the vat to its line and put it on a scale, without the plate. The wizard works out the density from the weight','Not filled to the line? Press that link: the saved density is used','After the print let the plate drip and weigh the vat again','Do the same with the Detail plate, or with Stretching for rubber'],
 see:[['Only one print weighed','A rough number.'],['Both weighed','An exact one.'],['Resin added during the print','Leave the weight empty.']],
 u:'The profile. The printer then shows the real resin use.'};
const GAFTER=['When the result is ready','Save the profile and pick it under Settings, Resin when you print with this resin. The result says which numbers were measured and which are usual values.'];
const guideOf=id=>id==='weigh'?GWEIGH:GUIDE.find(g=>g.id===id),GST=[1,2,3,4];
const guideFig=id=>id==='weigh'?'':`<div class="fig">${id==='time'?[[pic('c56'),'Channels open'],[pic('c98'),'Channels filled in'],[cubeSvg(0),'Bottom flat'],[cubeSvg(1),'Bottom bent']].map(([p,t])=>`<figure>${p}${t}</figure>`).join(''):id==='mini'?pic('mini'):art(id)}</div>`;
const guideSec=g=>`<h3 class="h">${g.n}</h3>${g.t?`<p class="mt">${g.w}. ${g.t[0].toUpperCase()+g.t.slice(1)}.</p>`:''}${guideFig(g.id)}<h4>Why</h4>${g.p.map(p=>`<p>${p}</p>`).join('')}<h4>How</h4><ol class="how">${g.how.map(x=>`<li>${x}</li>`).join('')}</ol><h4>What you see and what it means</h4><table>${g.see.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><h4>Where the result goes</h4><p>${g.u}</p>`;
function help(id){close();dlg(`<div class="in gs">${guideSec(guideOf(id))}</div><div class="row"><button data-go="close">Close</button><button class="sec" data-go="guide">Open the whole guide</button></div>`);const d=$('#dlg');d.className='gdlg';d.dataset.sec=id;$('#dlg .in').scrollTop=0}
/* The guide covers the wizard, which goes on underneath. Opened from a "?" it starts there. */
function openGuide(at){const to=(id,t)=>`<button data-at="${id}">${t}</button>`;localStorage.setItem('tmLabGuide','1');
 $('#gd').innerHTML=`<div class="row">${b('guideoff','Back to the wizard',1)}</div><div class="pg"><nav class="toc" aria-label="Contents"><details ${innerWidth>999?'open':''}><summary>Contents</summary>${to('intro','How it works')}${GST.map(e=>`<b>Stage ${e}. ${GSTAGE[e][0]}</b>`+GUIDE.filter(g=>g.e===e).map(g=>to(g.id,g.n)).join('')).join('')}<b>More</b>${to('weigh',GWEIGH.n)}${to('after',GAFTER[0])}</details></nav><article class="gp"><h2 class="ti">How to test a resin</h2><section class="gs" id="g-intro">${GINTRO.map(x=>`<h4>${x[0]}</h4><p>${x[1]}</p>`).join('')}</section>${GST.map(e=>`<div class="st"><h2>Stage ${e}. ${GSTAGE[e][0]}</h2><p class="mut">${GSTAGE[e][1]}</p></div>`+GUIDE.filter(g=>g.e===e).map(g=>`<section class="gs" id="g-${g.id}">${guideSec(g)}</section>`).join('')).join('')}<section class="gs" id="g-weigh">${guideSec(GWEIGH)}</section><section class="gs" id="g-after"><h3 class="h">${GAFTER[0]}</h3><p>${GAFTER[1]}</p></section></article></div>`;
 $('#gd').hidden=false;$('#main').hidden=$('#top [data-go=guide]').hidden=true;top();if(at)root.getElementById('g-'+at).scrollIntoView()}
function closeGuide(){$('#gd').hidden=true;$('#gd').innerHTML='';$('#main').hidden=$('#top [data-go=guide]').hidden=false;if(!S)draw()}
/* Offered once, before anybody has tested anything here. */
const guideInvite=()=>localStorage.getItem('tmLabGuide')||Object.keys(RECS).length?'':`<div class="inv"><p><b>First time here?</b><br>Read how the testing works: which tests there are, why, and in what order.</p>${b('guide','Read the guide')}${b('guideno','Not now',1)}</div>`;
