// Sets the icon and version text of the packaged Windows exe (pure JS, no wine).
const fs = require('fs');
const PE = require('pe-library');
const ResEdit = require('resedit');
const [exePath, icoPath] = process.argv.slice(2);
const exe = PE.NtExecutable.from(fs.readFileSync(exePath));
const res = PE.NtExecutableResource.from(exe);
const icoFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
if (!groups.length) throw new Error('no icon group in exe');
const g = groups[0];
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icoFile.icons.map((i) => i.data));
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
if (!vis.length) throw new Error('no version info in exe');
const vi = vis[0];
vi.setStringValues({ lang: vi.lang || 1033, codepage: 1200 }, {
  FileDescription: 'YB Dashboard', ProductName: 'YB Dashboard', CompanyName: 'Yasin Badaron',
  InternalName: 'YB Dashboard', OriginalFilename: 'YB Dashboard.exe', LegalCopyright: 'Yasin Badaron',
  FileVersion: '1.0.0', ProductVersion: '1.0.0'
});
vi.setFileVersion(1, 0, 0, 0, vi.lang || 1033);
vi.setProductVersion(1, 0, 0, 0, vi.lang || 1033);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('icon group', g.id, 'lang', g.lang, 'done');
