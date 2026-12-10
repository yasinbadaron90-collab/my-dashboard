// Carpool run buttons: who is on each run, from the day's marks (v154t). Run: node tests/carpool-run.mjs
import fs from 'fs'; import vm from 'vm';
const src = fs.readFileSync(new URL('../carpool.js', import.meta.url), 'utf8');
const a = src.indexOf('// ==== cpRun begin'), b = src.indexOf('// ==== cpRun end ====');
if (a < 0 || b < 0) { console.error('cpRun block not found'); process.exit(1); }
const ctx = {}; vm.createContext(ctx); vm.runInContext(src.slice(a, b), ctx);
const pdata = [{name:'David',defaultAmt:54},{name:'Lezaun',defaultAmt:54},{name:'Shireen',defaultAmt:54},{name:'Jose',defaultAmt:54}];
const tar = {full:54, half:27};
const day = o => Object.assign({notes:''}, ...Object.entries(o).map(([k,v]) => ({[k]: v})));
const full = {amt:54,paid:false}, none = {amt:0,paid:false}, half = (part) => ({amt:27,paid:false, ...(part?{part}:{})});
let bad = 0; const eq = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { bad++; console.log('FAIL', name, '\n  got ', g, '\n  want', w); } };
const run = (k, v, dd) => { const r = ctx.cpRunCore(k, v, dd, pdata, tar); return [r.who.join(','), r.stops.join(','), r.marked]; };
const all = day({David:full,Lezaun:full,Shireen:full,Jose:full});
eq('morning all', run('morning','regular',all), ['David,Lezaun,Jose,Shireen','Astron,Lezaun,Jose,Shireen',true]);
eq('evening all', run('evening','regular',all), ['Shireen,Jose,Lezaun,David','Shireen,Jose,Lezaun,David',true]);
eq('morning zonte all', run('morning','zonte',all), ['David,Shireen,Lezaun,Jose','Astron,Zonte,Lezaun,Jose',true]);
eq('evening zonte all', run('evening','zonte',all), ['Jose,Lezaun,Shireen,David','Jose,Lezaun,Zonte,David',true]);
const noDavid = day({David:none,Lezaun:full,Shireen:full,Jose:full});
eq('David absent morning', run('morning','regular',noDavid)[1], 'Lezaun,Jose,Shireen');
eq('David absent evening', run('evening','regular',noDavid)[1], 'Shireen,Jose,Lezaun');
const noShireen = day({David:full,Lezaun:full,Shireen:none,Jose:full});
eq('Shireen absent drops Zonte', run('morning','zonte',noShireen)[1], 'Astron,Lezaun,Jose');
eq('Shireen absent evening zonte', run('evening','zonte',noShireen)[1], 'Jose,Lezaun,David');
const lezAm = day({David:full,Lezaun:half('am'),Shireen:full,Jose:full});
eq('Lezaun AM: in morning', run('morning','regular',lezAm)[0], 'David,Lezaun,Jose,Shireen');
eq('Lezaun AM: out of evening', run('evening','regular',lezAm)[0], 'Shireen,Jose,David');
const lezPm = day({David:full,Lezaun:half('pm'),Shireen:full,Jose:full});
eq('Lezaun PM: out of morning', run('morning','regular',lezPm)[0], 'David,Jose,Shireen');
eq('Lezaun PM: in evening', run('evening','regular',lezPm)[0], 'Shireen,Jose,Lezaun,David');
const lezHalf = day({David:full,Lezaun:half(''),Shireen:full,Jose:full});
eq('half day, no tag: both runs', [run('morning','regular',lezHalf)[0].includes('Lezaun'), run('evening','regular',lezHalf)[0].includes('Lezaun')], [true,true]);
const stale = day({David:full,Lezaun:{amt:54,paid:false,part:'am'},Shireen:full,Jose:full});
eq('tag ignored when amount is a full day', run('evening','regular',stale)[0].includes('Lezaun'), true);
const partDay = day({David:full,Lezaun:{amt:81,paid:true,part:'am'},Shireen:full,Jose:full});
eq('odd part-day amount rides both', run('evening','regular',partDay)[0].includes('Lezaun'), true);
eq('nobody', run('morning','regular',day({David:none,Lezaun:none,Shireen:none,Jose:none})), ['','',true]);
eq('day not marked: everyone', run('morning','regular',undefined), ['David,Lezaun,Jose,Shireen','Astron,Lezaun,Jose,Shireen',false]);
eq('passenger without entry is absent', run('morning','regular',{notes:'',David:full}), ['David','Astron',true]);
// day choice: morning after noon looks at the next weekday; weekends skipped
const d = (s, h) => ctx.cpRunDate(s, new Date(2026, 11, 10 + 0, h)); // Thu 10 Dec 2026
const ymd = x => x.getFullYear() + '-' + (x.getMonth()+1) + '-' + x.getDate();
eq('Thu 08:00 morning = Thu', ymd(ctx.cpRunDate('morning', new Date(2026,11,10,8))), '2026-12-10');
eq('Thu 23:00 morning = Fri', ymd(ctx.cpRunDate('morning', new Date(2026,11,10,23))), '2026-12-11');
eq('Fri 23:00 morning = Mon', ymd(ctx.cpRunDate('morning', new Date(2026,11,11,23))), '2026-12-14');
eq('Thu 23:00 evening = Thu', ymd(ctx.cpRunDate('evening', new Date(2026,11,10,23))), '2026-12-10');
eq('Sat evening = Mon', ymd(ctx.cpRunDate('evening', new Date(2026,11,12,10))), '2026-12-14');
// v154t review additions
const pd2=[{name:'David',defaultAmt:45},{name:'Lezaun',defaultAmt:54},{name:'Shireen',defaultAmt:60},{name:'Jose',defaultAmt:54}];
const r2=(k,v,dd)=>ctx.cpRunCore(k,v,dd,pd2,tar).who.join(',');
eq('odd default 45 half=23 PM leaves morning', r2('morning','regular',{David:{amt:23,paid:false,part:'pm'},Lezaun:{amt:54},Shireen:{amt:60},Jose:{amt:54}}), 'Lezaun,Jose,Shireen');
eq('paid half AM leaves evening', r2('evening','regular',{David:full,Lezaun:{amt:27,paid:true,part:'am'},Shireen:{amt:60},Jose:{amt:54}}), 'Shireen,Jose,David');
eq('PM tag on Zonte morning', r2('morning','zonte',{David:full,Lezaun:full,Shireen:{amt:30,paid:false,part:'pm'},Jose:full}), 'David,Lezaun,Jose');
eq('notes-only day = not marked', ctx.cpRunCore('morning','regular',{notes:'x'},pd2,tar).marked, false);
eq('no passenger record uses tariff', ctx.cpRunCore('evening','regular',{David:{amt:27,part:'am'},Lezaun:full,Shireen:full,Jose:full},[],tar).who.join(','), 'Shireen,Jose,Lezaun');
eq('31 Dec after noon, 1 Jan holiday -> Mon 4 Jan', ymd(ctx.cpRunDate('morning', new Date(2026,11,31,13), x=>x.getMonth()===0&&x.getDate()===1)), '2027-1-4');
console.log(bad ? `\n${bad} FAILED` : '✅ carpool run checks passed');
process.exit(bad ? 1 : 0);
