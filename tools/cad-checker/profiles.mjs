export const PROFILES = Object.freeze({
  ironbark: Object.freeze({
    key: 'ironbark', name: 'Ironbark', defaultRoot: 'H:\\7. Tech Services', uncRoot: '\\\\IB-FILE-01\\Ironbark_No1\\7. Tech Services',
    masterSheet: 'All Holes Final', reportPrefix: 'Ironbark', masterFormat: '.xlsx',
    tails: Object.freeze({folder: '12. Exploration/0. 2026/9_Borehole QAQC/AutoCAd Audit/Borehole Tails', seam: 'LHD'}),
    sources: Object.freeze({
      master: '12. Exploration/IB Master Borehole Spreadsheet.xlsx',
      survey: '12. Exploration/2. Survey Request/IB- Survey Requests.xlsx',
      gasRegister: '12. Exploration/Ironbark Gas Compliance Register.xlsx',
      baseDwg: '9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6006 Ironbark No1 Borehole Base Map.dwg',
      gasDwg: '9. Drawing Register/1. Drawings/IB6000 OVERLAYS/IB6007 Ironbark No1 Gas Compliance Results.dwg'
    })
  }),
  carborough: Object.freeze({
    key: 'carborough', name: 'Carborough Downs', defaultRoot: 'G:\\16. Technical Services', uncRoot: '\\\\fitzroyoz.com\\global\\Carborough Downs (G)\\16. Technical Services',
    masterSheet: 'CDJV All Holes Final', reportPrefix: 'Carborough_Downs', masterFormat: '.xls',
    sources: Object.freeze({
      master: '17. Exploration/Master Borehole Spreadsheet.xls',
      survey: '17. Exploration/2026/2026 CD Survey Requests.xlsx',
      gasRegister: '4. Gas Drainage/16.4.1  Results/CDCMC Gas Compliance Register.xlsx',
      baseDwg: '11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6001 BHBasemap.dwg',
      gasDwg: '11. Drawing Register/29. Drawings/CD6000 OVERLAYS/CD6015 Gas Compliance Results.dwg'
    })
  })
});

export function getProfile(key = 'ironbark') {
  if (!Object.hasOwn(PROFILES, key)) throw new Error('Choose Ironbark or Carborough Downs in the desktop checker.');
  return PROFILES[key];
}
