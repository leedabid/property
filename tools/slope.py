"""단지 안팎 길의 평균 경사(%).

단지 경계 안과 경계에서 50m 안에 있는 길을 20m 토막으로 나누고, 토막마다 길 방향으로 앞뒤 40m 의 높이 차를 잰 뒤 길이로 평균한다.
- 예전에는 단지 중심에서 300m 떨어진 마주 보는 두 지점만 견줬다. 능선이나 골짜기를 끼면 양쪽 높이가 비슷해져
  비탈에 있는 단지가 평지로 나왔고(중앙하이츠빌), 평평한 단지도 뒷산 때문에 언덕으로 나왔다(힐스테이트상도센트럴파크).
- 고도 자료에 건물 높이가 섞여 있어, 주변 150m 안의 낮은 값(하위 20%)을 땅 높이로 본다. 그래서 짧고 가파른 구간은 실제보다 완만하게 나온다.
- 산길(path, track), 자동차 전용 도로, 터널과 다리는 뺀다.
"""
import math
import numpy as np, shapely, tifffile, scipy.ndimage as nd
import pyarrow as pa, pyarrow.compute as pc, pyarrow.parquet as pq

ROADS = ['residential', 'service', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'pedestrian', 'footway', 'steps', 'unknown']
NEAR, STEP, HALF, ENOUGH = 50, 20, 40, 200   # 길을 찾는 거리, 토막 길이, 앞뒤로 재는 거리, 길이 이만큼은 있어야 평균을 낸다 (m)
LATS, LONS = (38, 37, 36), (126, 127)        # 고도 파일 (북쪽부터)

def slopes(work, geoms, kx, ky, lon0, lat0):
    """geoms: 단지 경계(m 좌표, x = (경도 - lon0) * kx, y = (위도 - lat0) * ky)"""
    z = np.block([[tifffile.imread(f'{work}/dem/N{n}E{e}.tif').astype('float32') for e in LONS] for n in LATS])
    n = z.shape[1] // len(LONS); top = LATS[0] + 1
    z = nd.percentile_filter(z, 20, size=(5, 5))
    def ground(p):
        return nd.map_coordinates(z, [(top - lat0 - p[:, 1] / ky) * n - .5, (p[:, 0] / kx + lon0 - LONS[0]) * n - .5], order=1, mode='nearest')

    t = pq.read_table(f'{work}/seg.parquet', columns=['geometry', 'subtype', 'class', 'road_flags'])
    t = t.filter(pc.and_(pc.equal(t['subtype'], 'road'), pc.is_in(t['class'], value_set=pa.array(ROADS))))
    hid = [any({'is_tunnel', 'is_bridge', 'is_covered'} & set(f['values'] or []) for f in x or []) for x in t['road_flags'].to_pylist()]
    g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))[~np.array(hid)]
    g = shapely.transform(g, lambda a: np.column_stack([(a[:, 0] - lon0) * kx, (a[:, 1] - lat0) * ky]))
    xy, own = shapely.get_coordinates(shapely.segmentize(g, STEP), return_index=True)
    a, b = xy[:-1], xy[1:]; size = np.hypot(*(b - a).T); ok = (own[:-1] == own[1:]) & (size > .5)
    a, b, size = a[ok], b[ok], size[ok]; mid, way = (a + b) / 2, (b - a) / size[:, None]

    tree, out = shapely.STRtree(shapely.points(mid)), np.full(len(geoms), np.nan)
    for near in (NEAR, 100, 200, 400):                     # 길이 적은 단지만 조금씩 넓혀 찾는다
        left = np.where(np.isnan(out))[0]
        if not len(left): break
        i, j = tree.query(geoms[left], predicate='dwithin', distance=near)
        rise = np.abs(ground(mid[j] + way[j] * HALF) - ground(mid[j] - way[j] * HALF)) / (2 * HALF) * 100
        w = np.bincount(i, size[j], len(left)); s = np.bincount(i, size[j] * rise, len(left)); good = w >= ENOUGH
        out[left[good]] = s[good] / w[good]
    print('경사: 길을 못 찾은 단지', int(np.isnan(out).sum()))
    return np.nan_to_num(out)
