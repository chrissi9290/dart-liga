// ============================================================
//  Konfiguration
//  Solange supabaseUrl leer ist, läuft die Seite im DEMO-MODUS:
//  alle Daten liegen nur in diesem Browser (localStorage).
//  Für echte Online-Ligen: Supabase-Projekt anlegen (siehe README.md)
//  und hier URL + "anon public" Key eintragen.
// ============================================================
export const CONFIG = {
  supabaseUrl: 'https://tqctedjeeosgosegwwax.supabase.co',
  supabaseAnonKey: 'sb_publishable_MgzR6QKrHGciXlnRBIjlCA_Bwn28ngB',

  siteName: 'Dart-Liga',
  pointsWin: 2,             // Tabellenpunkte für einen Sieg
  pointsLoss: 0,
  defaultLeagueMonths: 3,   // Liga-Laufzeit
};
