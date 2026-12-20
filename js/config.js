// ============================================================
//  Konfiguration
//  Solange supabaseUrl leer ist, läuft die Seite im DEMO-MODUS:
//  alle Daten liegen nur in diesem Browser (localStorage).
//  Für echte Online-Ligen: Supabase-Projekt anlegen (siehe README.md)
//  und hier URL + "anon public" Key eintragen.
// ============================================================
export const CONFIG = {
  // DartPulse ist komplett kostenlos: keine Gebühren, kein Startgeld, kein Preisgeld (auch nicht einschaltbar)
  kostenlos: true,
  // Betreiber für Impressum und Datenschutzerklärung (Pflichtangaben, § 5 DDG)
  legal: { name: '', street: '', city: '', email: '' },
  supabaseUrl: 'https://tqctedjeeosgosegwwax.supabase.co',
  supabaseAnonKey: 'sb_publishable_MgzR6QKrHGciXlnRBIjlCA_Bwn28ngB',

  // Öffentlicher VAPID-Schlüssel für Push-Nachrichten (im Admin-Bereich erzeugen, siehe README)
  vapidPublicKey: '',

  // KI-Bildprüfung mit Claude einschalten (braucht die Edge Function "referee" + ANTHROPIC_API_KEY, siehe README)
  aiReferee: false,

  siteName: 'DartPulse',   // Name der Seite (oben links und im Browser-Tab)
  siteUrl: 'https://dartpulse.de/',   // öffentliche Adresse (für Links aus dem Offline-Turnier)
  pointsWin: 2,             // Tabellenpunkte für einen Sieg
  pointsLoss: 0,
  defaultLeagueMonths: 3,   // Liga-Laufzeit
};
