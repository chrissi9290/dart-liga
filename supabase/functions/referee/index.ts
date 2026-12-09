// Supabase Edge Function "referee": KI-Bildprüfung mit Claude (Anthropic)
// Bekommt ein Kamerabild (JPEG, Base64) und die von Autodarts erkannten Darts
// und lässt Claude prüfen, ob das Bild dazu passt.
//
// Secrets (Dashboard → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY   dein Schlüssel von console.anthropic.com
//   ANTHROPIC_MODEL     optional, Standard: claude-sonnet-5-5
// "Verify JWT" eingeschaltet lassen: nur angemeldete Spieler dürfen prüfen.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (!key) return json({ error: 'ANTHROPIC_API_KEY ist nicht gesetzt' }, 500);
    const { image, darts } = await req.json();
    if (!image || typeof image !== 'string' || image.length > 4_000_000) return json({ error: 'Kein oder zu großes Bild' }, 400);
    const reported = Array.isArray(darts) ? darts.slice(0, 3).map(String) : [];

    const prompt = `Du bist Schiedsrichter bei einem Steeldart-Spiel. Auf dem Kamerabild steckt die letzte Aufnahme (bis zu 3 Darts) im Board.
Das automatische Erkennungssystem meldet: ${reported.length ? reported.join(', ') : 'keine Darts'}.
Bezeichnungen: "T20" = Triple 20, "D16" = Double 16, "20" = Single 20, "25" = Single Bull, "BULL" = Bullseye, "Miss" = daneben.
Prüfe, in welchen Feldern die Darts tatsächlich stecken (achte auf die Spitze, nicht auf den Flight), und vergleiche mit der Meldung.
Antworte NUR mit JSON in genau dieser Form:
{"verdict":"ok|mismatch|unclear","seen":["T20","20","5"],"comment":"kurze Begründung auf Deutsch"}
"unclear" nur, wenn Darts verdeckt oder das Bild zu unscharf ist.`;

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5-5',
        max_tokens: 400,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text: prompt },
        ] }],
      }),
    });
    const out = await r.json();
    if (!r.ok) return json({ error: out?.error?.message || `Anthropic-Fehler ${r.status}` }, 502);
    const text = (out.content || []).map((c: { text?: string }) => c.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    let result = { verdict: 'unclear', seen: [] as string[], comment: text.slice(0, 300) };
    if (m) { try { result = { ...result, ...JSON.parse(m[0]) }; } catch { /* Text als Kommentar */ } }
    return json(result);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
