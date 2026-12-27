"""이름표를 놓을 점. 가운데가 단지 밖이면(ㄱ자 단지, 길 건너로 나뉜 단지) 가장 가까운 단지 안쪽으로 옮긴다."""
import shapely

NEAR, INNER = 5, (15, 8, 4, 0)      # 이만큼까지는 그대로 둔다, 경계에서 떨어질 거리 (m)

def label_point(g):
    """g: 단지 경계(m 좌표)"""
    c = shapely.centroid(g)
    if shapely.distance(c, g) <= NEAR: return c
    for d in INNER:                             # 되도록 경계에서 떨어진 안쪽
        q = shapely.buffer(g, -d)
        if not shapely.is_empty(q): return shapely.get_point(shapely.shortest_line(c, q), -1)
    return shapely.point_on_surface(g)
