import type { SvgNativeSeat } from './svgNativeSeatLayout';

export const VAKHTANGOV_MAIN = '5f3dedaa08192a003157dc6d';

// Main stage, layout 1564. The official plan faces the viewer with the stage
// below. Reading right to left, these x coordinates are folding chairs.
// https://vakhtangov.ru/theatre/stages/main/
const rows: [number, number, number, number?, number?][] = [
  // Number of points (including folds), A, Б, В, Г.
  [24,1023,783], [27,1043,783,0,477], [26,1043,783], [26,1043,783],
  [27,1043,783,0,477], [27,1043,783,0,477], [31,949,567,1109,387],
  [26,949,567], [26,949,567], [27,949,567,1070,447], [25,949,567],
  [25,949,567,1049,467], [24,949,567,0,487], [22,949,568,1009,508],
  [20,949,568], [16,899,599], [8,879,639],
];

type Point = Pick<SvgNativeSeat, 'xPct' | 'yPct'>;
const x = (p: Point) => Math.round(p.xPct * 14.94);
const xy = (p: Point) => x(p) + ',' + Math.round(p.yPct * 12.92);

export function vakhtangovSeats(layout: unknown, seats: SvgNativeSeat[]) {
  const data = layout as {pbilet?:{layoutId?:string}, allSeatCoordinates?:Point[]} | null;
  const points = data?.allSeatCoordinates;
  if (String(data?.pbilet?.layoutId) !== '1564' || seats.length !== 1044 ||
      !Array.isArray(points) || points.length !== 1055 || points.some(p => !p || !Number.isFinite(p.xPct) || !Number.isFinite(p.yPct))) return seats;
  const byPoint = new Map(points.map(p => [xy(p),p]));
  const used = new Set(seats.map(xy));
  if (byPoint.size !== points.length || used.size !== seats.length || seats.some(s => !byPoint.has(xy(s)))) return seats;

  // Recover only known, unlabelled points. Never interpolate in the aisles.
  const box = ['1211,991','1234,991','1257,991','1204,972','1228,972','1251,972','1196,952','1222,953'];
  if (['517,1195',...box].some(k => used.has(k) || !byPoint.has(k))) return seats;
  const result = seats.filter(s => s.sector !== 'пaptep' || Number(s.row)>17);
  for (const [i,[count,...folds]] of rows.entries()) {
    const row = String(i+1);
    const line: Point[] = seats.filter(s => s.sector === 'пaptep' && s.row === row);
    if (i===0) line.push(byPoint.get('517,1195')!);
    const expectedY = (i<6 ? 1195 : 1161) - 22*i;
    if (line.some(p => Math.round(p.yPct*12.92)!==expectedY)) return seats;
    if (line.length !== count || folds.some(px => px && !line.some(p => x(p)===px))) return seats;
    let number = i===15 ? 2 : 1;
    for (const point of line.sort((a,b) => x(b)-x(a))) {
      const fold = folds.indexOf(x(point));
      // Row 17 has a central gap between seats 3 and 8.
      if (i===16 && number===4) number=8;
      const seat = fold<0 ? String(number++) : 'АБВГ'[fold];
      result.push({...point,sector:'Партер',row,seat});
    }
  }
  box.forEach((key,i) => result.push({...byPoint.get(key)!,sector:'Ложа бенуара 2 левая сторона',row:'1',seat:String(i+1)}));
  return result;
}

export function vakhtangovSector(sector?: string, seat?: string) {
  const match = /^партер откидное ([абвг])$/i.exec(sector?.trim() ?? '');
  return match && match[1].toUpperCase()===seat?.toUpperCase() ? 'Партер' : sector;
}
