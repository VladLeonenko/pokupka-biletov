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
  if (['517,1195','1232,1079','609,787',...box].some(k => used.has(k) || !byPoint.has(k))) return seats;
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
  result.push({...byPoint.get('1232,1079')!,sector:'Ложа бенуара 1 левая сторона',row:'1',seat:'5'});
  // Official main-stage photo shows 14 at the far end of row 18.
  result.push({...byPoint.get('609,787')!,sector:'Партер',row:'18',seat:'14'});

  // The numbered plans face opposite directions. In our stage-below view
  // А is rightmost and Б leftmost. The import numbered folds as ordinary seats.
  // kinoafisha.info/russia/msk/places/teatr-im-vahtangova_id123184/halls/1901/
  const levels: [string,number[],number[],number[]][] = [
    ['amфиteatp',[21,24,23,23,23,23,24],[1,2,3,4,5,6],[2,3,4,5,6]],
    ['beльэtaж',[29,28,29,33,32,33],[1,4],[1,4,6]],
    ['baлkon',[29,28,28,30,34,32],[1,5],[1,5,6]],
  ];
  const corrected = new Map<SvgNativeSeat,string>();
  for (const [sector,counts,foldA,foldB] of levels) {
    for (const [i,count] of counts.entries()) {
      const row = i+1;
      if (!foldA.includes(row) && !foldB.includes(row)) continue;
      const line = result.filter(p=>p.sector===sector && p.row===String(row)).sort((a,b)=>x(b)-x(a));
      if (line.length!==count || line.some((p,j)=>p.seat!==String(j+1))) return seats;
      line.forEach((p,j)=>{
        const label = j===0 && foldA.includes(row) ? 'А' :
          j===count-1 && foldB.includes(row) ? 'Б' : String(j+(foldA.includes(row)?0:1));
        corrected.set(p,label);
      });
    }
  }
  return result.map(p=>corrected.has(p) ? {...p,seat:corrected.get(p)!} : p);
}

export function vakhtangovSector(sector?: string, seat?: string) {
  const fold = /^(амфитеатр|бельэтаж|балкон) откидное$/i.exec(sector?.trim() ?? '');
  if (fold && /^[аб]$/i.test(seat ?? '')) return fold[1];
  const match = /^партер откидное ([абвг])$/i.exec(sector?.trim() ?? '');
  return match && match[1].toUpperCase()===seat?.toUpperCase() ? 'Партер' : sector;
}

// The supplier uses row 0 for boxes with continuous numbering.
export function vakhtangovRow(sector?: string, row?: string, seat?: string) {
  // Box 3 uses continuous numbering 1–3, 4–6, 7–8, 9–10 across four physical rows.
  if (row === '3' && /^ложа бенуара 3 (?:левая|правая) сторона$/i.test(sector?.trim() ?? '') &&
      (seat === '7' || seat === '8')) return '1';
  return row === '0' && /^ложа (?:бенуара|бельэтажа|балкона) [1-4] (?:левая|правая) сторона$/i.test(sector?.trim() ?? '') ? '1' : row;
}
