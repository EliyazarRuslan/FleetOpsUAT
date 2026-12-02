/**
 * Fictional data for guide screenshots. Every name, company and plate here is
 * invented. Plates follow SGD1001A..SGD1060Z only. Fixtures must use these.
 */
export const FAKE = {
  people: [
    'Aiden Tan', 'Brenda Lim', 'Calvin Ong', 'Daphne Koh', 'Ethan Goh',
    'Fiona Chua', 'Gareth Ng', 'Hannah Sim', 'Isaac Teo', 'Jolene Yeo',
    'Kelvin Ho', 'Lydia Chan', 'Marcus Low', 'Nadia Rahman', 'Owen Pang',
    'Priya Nair', 'Quincy Lau', 'Rachel Seah', 'Sean Toh', 'Tiffany Wee',
    'Umar Hakim', 'Vivian Foo',
  ],
  /** CCR-style first names (the controllers who run the board). */
  ccrs: [
    'Aiden', 'Brenda', 'Calvin', 'Daphne', 'Ethan',
    'Fiona', 'Gareth', 'Hannah', 'Isaac', 'Jolene', 'Kelvin', 'Lydia',
  ],
  companies: [
    'Meridian Logistics Pte Ltd', 'Harbourline Trading Pte Ltd', 'Sunbird Catering Pte Ltd',
    'Kestrel Engineering Pte Ltd', 'Lotus Bay Hospitality Pte Ltd', 'Northgate Medical Pte Ltd',
    'Silverfin Marine Pte Ltd', 'Bluewren Consulting Pte Ltd', 'Orchid Row Realty Pte Ltd',
    'Tidewater Foods Pte Ltd', 'Quarry Hill Builders Pte Ltd', 'Pinewood Education Pte Ltd',
    'Redcliff Retail Pte Ltd', 'Marigold Events Pte Ltd', 'Ironbark Security Pte Ltd',
    'Cedarwell Pharma Pte Ltd', 'Saffron Lane Dining Pte Ltd', 'Westbrook Media Pte Ltd',
  ],
  plates: Array.from({ length: 60 }, (_, i) => `SGD${1001 + i}${'ABCDEFGHJKLMNPRSTUXYZ'[i % 21]}`),
  models: [
    'Toyota Corolla Altis 1.6', 'Toyota Camry 2.5', 'Toyota Vios 1.5', 'Toyota Prius 1.8 Hybrid',
    'Toyota Alphard 2.5', 'Toyota Hiace 2.8', 'Honda Civic 1.6', 'Honda Vezel 1.5 Hybrid',
    'Honda Odyssey 2.4', 'Hyundai Avante 1.6', 'Hyundai Ioniq 5', 'Kia Cerato 1.6',
    'Mazda 3 1.5', 'Nissan Serena 2.0 Hybrid', 'Mercedes-Benz E200', 'BMW 520i',
    'Volkswagen Caddy Maxi 2.0', 'Mitsubishi Attrage 1.2',
  ],
  workshops: [
    'Eastside Auto Works', 'Bayfront Motor Care', 'Kallang Precision Garage', 'Jurong Drive Service Centre',
    'Tampines Body and Paint', 'Woodlands Fleet Workshop', 'Sembawang Auto Clinic', 'Ubi Motor Hub',
    'Pasir Panjang Repair Bay',
  ],
};

const DAY_MS = 86_400_000;
/** Anchor: 2026-12-03 00:00 SGT (UTC+8). */
const ANCHOR_UTC_MS = Date.UTC(2026, 11, 3) - 8 * 3_600_000;

/** ISO string in SGT (+08:00), `offsetDays` from 2026-12-03, at `time` ("HH:mm", default 09:00). */
export function fakeDate(offsetDays: number, time = '09:00'): string {
  const [hh, mm] = time.split(':').map(Number);
  const wall = new Date(ANCHOR_UTC_MS + offsetDays * DAY_MS + 8 * 3_600_000); // SGT wall clock as UTC fields
  const p = (n: number) => String(n).padStart(2, '0');
  return `${wall.getUTCFullYear()}-${p(wall.getUTCMonth() + 1)}-${p(wall.getUTCDate())}T${p(hh)}:${p(mm)}:00+08:00`;
}
