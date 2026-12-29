// Connects to the station and prints its current readings: node check.mjs
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient, toMetric } from './weatherlink.mjs';

const envFile = fileURLToPath(new URL('.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { WEATHERLINK_API_KEY, WEATHERLINK_API_SECRET, WEATHERLINK_STATION_ID } = process.env;

async function main() {
  if (!WEATHERLINK_API_KEY || !WEATHERLINK_API_SECRET) {
    throw new Error('חסרים מפתחות: יש למלא WEATHERLINK_API_KEY ו-WEATHERLINK_API_SECRET בקובץ .env');
  }
  const client = createClient({ apiKey: WEATHERLINK_API_KEY, apiSecret: WEATHERLINK_API_SECRET });

  const stations = await client.stations();
  console.log(`התחברות הצליחה. תחנות בחשבון: ${stations.length}`);
  for (const s of stations) console.log(`  ${s.station_id}  ${s.station_name}`);

  const stationId = WEATHERLINK_STATION_ID || stations[0]?.station_id;
  if (!stationId) throw new Error('לא נמצאה תחנה בחשבון');

  console.log(`\nנתונים נוכחיים מתחנה ${stationId}:`);
  console.table(toMetric(await client.current(stationId)));
}

main().catch((err) => {
  console.error(`החיבור נכשל${err.status ? ` (HTTP ${err.status})` : ''}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ''}`);
  process.exitCode = 1;
});
