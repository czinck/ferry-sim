// Geo-referencing for the Hudson map. We place the real ferry terminals at
// their actual GPS coordinates and project everything to a local east-north
// metre grid (equirectangular about a centre point — fine over a few km).
//
// World axes match the sim: +x = east, +y = north, in metres.

export interface LatLon {
  lat: number;
  lon: number;
}

// Projection origin, mid-river between Hoboken and Midtown.
const LAT0 = 40.76;
const LON0 = -74.013;
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos((LAT0 * Math.PI) / 180);

export function project(p: LatLon): { x: number; y: number } {
  return {
    x: (p.lon - LON0) * M_PER_DEG_LON,
    y: (p.lat - LAT0) * M_PER_DEG_LAT,
  };
}

export interface TerminalSpec {
  name: string;
  at: LatLon;
  // Direction the slip opening faces (toward open water), radians CCW from east.
  openAngle: number;
}

// The Hoboken -> Lincoln Harbor -> Midtown run (NY Waterway geography).
export const TERMINALS: TerminalSpec[] = [
  {
    name: "Hoboken / 14th St",
    at: { lat: 40.7565, lon: -74.0244 },
    openAngle: 0.0, // faces east into the river
  },
  {
    name: "Lincoln Harbor",
    at: { lat: 40.7647, lon: -74.0166 },
    openAngle: -0.35, // faces ESE into the river
  },
  {
    name: "Midtown / W 39th",
    at: { lat: 40.7617, lon: -74.0035 },
    openAngle: Math.PI, // Pier 79 slip faces west into the river
  },
];
