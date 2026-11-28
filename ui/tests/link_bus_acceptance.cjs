// Link works on a bus: pick a bus on the Link page, arm a mod pad, tap a knob of the bus's effect on the FX page, and the link shows on both pages.
// Screenshots go to ../artifacts/link-buses/ (git-ignored). SDL uses the silent dummy sink.
'use strict';
require('./deck_guard.cjs');
const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const ROOT = path.resolve(__dirname,'..');
const SHOTS = path.join(ROOT,'..','artifacts','link-buses');
let app;
(async () => {
  fs.mkdirSync(SHOTS,{recursive:true});
  const data = fs.mkdtempSync(path.join(os.tmpdir(),'decksynth-linkbus-'));
  app = await _electron.launch({
    executablePath: path.join(ROOT,'node_modules','electron','dist','electron'),
    args: ['electron/playwright-main.cjs'], cwd: ROOT,
    env: {...process.env, DECKSYNTH_UI_PREVIEW:'0', DECKSYNTH_DATA_DIR:data, DECKSYNTH_NO_AUTOSAVE:'1', SDL_AUDIODRIVER:'dummy', ELECTRON_OZONE_PLATFORM_HINT:'x11'},
    timeout: 20000,
  });
  const p = await app.firstWindow({timeout:18000});
  p.setDefaultTimeout(8000);
  const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  await p.waitForFunction(()=>document.querySelector('.footer-status')?.textContent?.includes('CONNECTED'),null,{timeout:20000});
  for (const h of [718,800]) {
    await p.setViewportSize({width:1280,height:h});
    await p.waitForFunction(([w,hh])=>innerWidth===w&&innerHeight===hh,[1280,h]);
    // 1. the bus chips are on the Link page; picking Bus A shows that bus's mod pads
    await p.getByRole('tab',{name:/^Link$/}).click();
    const chip=p.locator('button[aria-label^="Bus A"]').first();
    await chip.waitFor();
    const cb=await chip.boundingBox();
    assert.ok(cb.height>=44&&cb.width>=44,'bus chip is a 44 px target: '+JSON.stringify(cb));
    await chip.click();
    assert.equal(await chip.getAttribute('aria-pressed'),'true','Bus A is the one shown');
    await p.locator('section[aria-label="Link"][data-track="-1"]').waitFor();
    await p.screenshot({path:path.join(SHOTS,'link-bus-a-'+h+'.png')});
    // 2. arm Mod pad 1, go to the FX page (still on the bus) and tap a knob of its first effect
    await p.getByRole('button',{name:'Link Mod pad 1 to knobs'}).click();
    await p.getByRole('tab',{name:/^FX$/i}).first().click();
    await p.locator('section[aria-label="Bus A feeds"]').waitFor();
    const cell=p.locator('.fx-card-module .fx-knob-cell').first();
    await cell.waitFor();
    assert.equal(await cell.locator('.fx-route-dots').count(),0,'no link yet');
    await cell.locator('.knob-target').first().click();
    await cell.locator('.fx-route-dots').waitFor();
    await p.screenshot({path:path.join(SHOTS,'bus-fx-linked-'+h+'.png')});
    // 3. the Link page lists the link; unlink it again with the same tap
    await p.getByRole('tab',{name:/^Link$/}).click();
    await p.locator('.lp-links').getByRole('button',{name:/By name/}).waitFor();
    assert.ok((await p.locator('.lp-links').innerText()).trim().length>0);
    await p.getByRole('tab',{name:/^FX$/i}).first().click();
    await p.locator('.fx-card-module .fx-knob-cell').first().locator('.knob-target').first().click();
    await cell.locator('.fx-route-dots').waitFor({state:'detached'});
    await p.getByRole('tab',{name:/^Link$/}).click();
    await p.getByRole('button',{name:'Link Mod pad 1 to knobs'}).click(); // disarm
    await p.getByRole('tab',{name:/^FX$/i}).first().click();
    await p.getByRole('button',{name:/^Edit track 1 /}).click();
    await p.locator('.fx-card-module').first().waitFor();
  }
  assert.deepEqual(errors,[]);
  console.log('link_bus_acceptance: ok');
})().catch(err=>{console.error('FAIL',err.stack||err);process.exitCode=1;}).finally(()=>app&&app.close());
