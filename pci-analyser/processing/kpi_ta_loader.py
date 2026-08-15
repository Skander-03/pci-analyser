"""Parse export KPI Timing Advance (kpiTA) — format Huawei CMO/U2020."""


def load_kpi_ta(path: str) -> dict:
    """
    Parse kpiTA CSV et calcule une courbe de tendance 24h par cellule.

    Format : 7 lignes d'en-tête à ignorer, puis :
      Col 0 : timestamp "DD-MM-YYYY HH:MM"
      Col 3 : cell_name
      Col 7 : valeur TA moyenne (float)

    Retourne {cell_name: {avg, min, max, t_avg, t_min, t_max, trend: [...]}}
    où trend = liste de 24 points horaires avec avg/min/max + date du min/max.
    """
    import pandas as pd

    df = pd.read_csv(
        path,
        skiprows=7,
        header=None,
        usecols=[0, 3, 7],
        names=['ts', 'cell_name', 'ta'],
        dtype=str,
        on_bad_lines='skip',
        encoding_errors='replace',
    )
    df = df.dropna(subset=['cell_name', 'ta'])
    df['cell_name'] = df['cell_name'].str.strip()
    df['ta'] = pd.to_numeric(df['ta'].str.strip(), errors='coerce')
    df = df.dropna(subset=['ta'])

    ts = df['ts'].str.strip()
    df['hour'] = ts.str.extract(r'\s(\d{1,2}):\d{2}$')[0].astype(float).fillna(0).astype(int)
    df['date'] = ts.str.extract(r'^(\d{2}-\d{2}-\d{4})')[0].fillna('')

    result = {}
    for cell_name, grp in df.groupby('cell_name', sort=False):
        ta_vals = grp['ta']

        # ── Tendance horaire (moyenne de chaque heure sur tous les jours) ──
        trend = []
        for h, h_grp in grp.groupby('hour', sort=True):
            vals  = h_grp['ta'].values
            dates = h_grp['date'].fillna('').values
            imin  = int(vals.argmin())
            imax  = int(vals.argmax())
            min_d = str(dates[imin]) if dates[imin] else '—'
            max_d = str(dates[imax]) if dates[imax] else '—'
            trend.append({
                'h':     int(h),
                'avg':   round(float(vals.mean()), 3),
                'min':   round(float(vals.min()),  3),
                'min_d': min_d,
                'max':   round(float(vals.max()),  3),
                'max_d': max_d,
                'n':     int(len(vals)),
            })

        # Stats sur la courbe de tendance (min/max des moyennes horaires)
        t_avgs = [t['avg'] for t in trend]
        t_avg  = round(sum(t_avgs) / len(t_avgs), 3) if t_avgs else 0.0
        t_min  = round(min(t_avgs), 3)               if t_avgs else 0.0
        t_max  = round(max(t_avgs), 3)               if t_avgs else 0.0

        result[cell_name] = {
            'avg':   round(float(ta_vals.mean()), 3),  # moyenne globale brute
            'min':   round(float(ta_vals.min()),  3),
            'max':   round(float(ta_vals.max()),  3),
            'trend': trend,   # courbe 24h
            't_avg': t_avg,   # moyenne de la tendance
            't_min': t_min,   # point le plus bas de la tendance
            't_max': t_max,   # point le plus haut de la tendance
        }

    return result
