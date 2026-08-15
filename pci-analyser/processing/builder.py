import math
import pandas as pd
from config import (
    CONE_COLORS, CONE_COLOR_UNKNOWN, CONE_OPENING_DEG, CONE_RADIUS_M, CONE_STEPS,
    SITE_COLOR_OK, SITE_COLOR_INTRA, EARTH_RADIUS_M, PCI_MODULO,
)
from processing.anomalies import intra_collision_info, modulo_conflict_info


def cone_polygon(lat, lon, azimuth_deg, opening_deg=CONE_OPENING_DEG,
                 radius_m=CONE_RADIUS_M, steps=CONE_STEPS):
    R    = EARTH_RADIUS_M
    half = opening_deg / 2
    pts  = [[lat, lon]]
    for i in range(steps + 1):
        angle = math.radians(azimuth_deg - half + i * (opening_deg / steps))
        dlat  = (radius_m * math.cos(angle)) / R
        dlon  = (radius_m * math.sin(angle)) / (R * math.cos(math.radians(lat)))
        pts.append([lat + math.degrees(dlat), lon + math.degrees(dlon)])
    pts.append([lat, lon])
    return pts


def build_sites(df: pd.DataFrame, details_map: dict | None = None, gnodeb_id_map: dict | None = None) -> list:
    """
    details_map: {(canonical_id, nr_cell_id_int) → {pci, cell_name, ssb_frequency, duplex_mode}}
    Enrichit les cellules NR avec les données du fichier détails si fourni.
    """
    df = df.copy()
    # Pre-enrich NR PCI + SSB frequency from details_map so anomaly detection uses correct values.
    if details_map and "_generation" in df.columns and "_canonical_id" in df.columns:
        nr_mask = df["_generation"] == "NR"
        if nr_mask.any():
            # Lookup sur les seules colonnes nécessaires (zip de colonnes brutes)
            # plutôt que df.apply(func, axis=1) : apply(axis=1) reconstruit un
            # objet Series pandas couvrant TOUTES les colonnes du DataFrame à
            # chaque ligne (CellName, azimuth, _site_id, ... une vingtaine de
            # colonnes), même si la fonction n'en lit que 2 — ici on ne touche
            # que _canonical_id/Cell_ID/PCI, ce qui est nettement plus rapide
            # sur un gros fichier NR tout en gardant le même comportement
            # (même clé de lookup, même repli sur la valeur d'origine en cas
            # d'erreur de conversion).
            def _nr_det(canonical, cell_id):
                try:
                    return details_map.get((str(canonical), int(str(cell_id))))
                except Exception:
                    return None

            nr_canonical = df.loc[nr_mask, "_canonical_id"]
            nr_cell_id   = df.loc[nr_mask, "Cell_ID"]
            nr_pci       = df.loc[nr_mask, "PCI"]
            dets = [_nr_det(c, cid) for c, cid in zip(nr_canonical, nr_cell_id)]

            df.loc[nr_mask, "PCI"]       = [d["pci"] if d else p for d, p in zip(dets, nr_pci)]
            df.loc[nr_mask, "_ssb_freq"] = [d.get("ssb_frequency") if d else None for d in dets]

    sites_data = []
    has_gen_col = "_generation" in df.columns

    for (slat, slon), group_df in df.groupby(["_site_lat", "_site_lon"]):
        site_id = group_df["_canonical_id"].iloc[0]

        # Intra-collision + modulo conflict check per generation
        if has_gen_col:
            bad_cells, bad_sectors_intra = set(), set()
            bad_sectors_modulo, raw_modulo_cfs = set(), []
            for _gen, _gen_df in group_df.groupby("_generation"):
                bc, bs = intra_collision_info(_gen_df)
                bad_cells |= bc
                bad_sectors_intra |= bs
                bsm, mc = modulo_conflict_info(_gen_df, opening_deg=CONE_OPENING_DEG)
                bad_sectors_modulo |= bsm
                raw_modulo_cfs.extend(mc)
        else:
            bad_cells, bad_sectors_intra = intra_collision_info(group_df)
            bad_sectors_modulo, raw_modulo_cfs = modulo_conflict_info(group_df, opening_deg=CONE_OPENING_DEG)

        sectors_out = []
        for sid, sec_df in group_df.groupby("_sector_id"):
            sid        = str(sid)
            proto      = str(sec_df["_protocole"].iloc[0])
            generation = str(sec_df["_generation"].iloc[0]) if has_gen_col else "LTE"
            is_nr      = generation == "NR"

            try:
                az_vals = pd.to_numeric(sec_df["azimuth"], errors="coerce").dropna()
                az = float(az_vals.iloc[0]) if len(az_vals) > 0 else None
            except (KeyError, IndexError):
                az = None

            # Build cells — enrich NR cells from details_map if available
            has_nr_info  = "_nr_info" in sec_df.columns
            canonical    = str(sec_df["_canonical_id"].iloc[0]) if "_canonical_id" in sec_df.columns else ""
            records      = sec_df[["CellName", "Cell_ID", "PCI", "_protocole",
                                   "_porteuse", "_sector_num"]].to_dict("records")
            nr_info_vals = sec_df["_nr_info"].tolist() if has_nr_info else [None] * len(records)
            gen_vals     = sec_df["_generation"].tolist() if has_gen_col else ["LTE"] * len(records)

            cells = []
            for i, r in enumerate(records):
                gen = gen_vals[i]
                pci = int(r["PCI"])
                cell_name = str(r["CellName"])
                nr_cell_id = str(r["Cell_ID"])
                ssb_frequency = None
                duplex_mode = None
                frequency_band = None

                if gen == "NR" and details_map:
                    try:
                        det = details_map.get((canonical, int(nr_cell_id)))
                    except (ValueError, TypeError):
                        det = None
                    if det:
                        pci            = det["pci"]
                        cell_name      = det["cell_name"]
                        ssb_frequency  = det.get("ssb_frequency")
                        duplex_mode    = det.get("duplex_mode")
                        frequency_band = det.get("frequency_band")

                cells.append({
                    "name":           cell_name,
                    "cell_id":        nr_cell_id,
                    "pci":            pci,
                    "pci_group":      pci % PCI_MODULO,
                    "bande":          str(r["_porteuse"]) + str(r["_sector_num"]),
                    "protocole":      str(r["_protocole"]),
                    "generation":     gen,
                    "dup_intra":      cell_name in bad_cells or str(r["CellName"]) in bad_cells,
                    "nr_info":        nr_info_vals[i] if isinstance(nr_info_vals[i], dict) else None,
                    "ssb_frequency":  ssb_frequency,
                    "duplex_mode":    duplex_mode,
                    "frequency_band": frequency_band,
                })

            pcis_set     = {c["pci"] for c in cells if c["protocole"] not in ("OTHER",)}
            all_same_pci = len(pcis_set) == 1

            if proto == "OTHER":
                status     = "ok"
                cone_color = CONE_COLOR_UNKNOWN
            else:
                is_intra   = sid in bad_sectors_intra
                pci_incon  = False if is_nr else len(pcis_set) > 1
                status     = "warn_pci" if pci_incon else ("intra" if is_intra else "ok")
                cone_color = CONE_COLORS[list(pcis_set)[0] % PCI_MODULO] if all_same_pci else CONE_COLOR_UNKNOWN

            cone_pts = cone_polygon(slat, slon, az) if az is not None else None

            raw_num      = sid.split("_S")[-1] if "_S" in sid else sid
            is_split_sec = raw_num.endswith("X")
            clean_num    = raw_num[:-1] if is_split_sec else raw_num
            if is_nr:
                # FDD et TDD partagent le même numéro de secteur physique (même azimut)
                # mais sont désormais des groupes distincts → suffixe pour les différencier.
                proto_tag = f" ({proto})" if proto in ("FDD", "TDD") else ""
                sec_label = f"NR Secteur {clean_num} Split{proto_tag}" if is_split_sec else f"NR Secteur {clean_num}{proto_tag}"
            else:
                sec_label = f"Secteur {clean_num} Split" if is_split_sec else f"Secteur {clean_num}"

            sectors_out.append({
                "id":                  sid,
                "label":               sec_label,
                "generation":          generation,
                "status":              status,
                "protocole":           proto,
                "lat":                 float(slat),
                "lon":                 float(slon),
                "azimuth":             az,
                "cone":                cone_pts,
                "cone_color":          cone_color,
                "cells":               cells,
                "conflicts":           [],
                "has_modulo_conflict": sid in bad_sectors_modulo,
                "modulo_conflicts":    [],   # rempli ci-dessous
            })

        # Remplir modulo_conflicts avec les labels lisibles des secteurs en conflit
        label_lkp = {sec["id"]: sec["label"] for sec in sectors_out}
        for sec in sectors_out:
            sid = sec["id"]
            sec["modulo_conflicts"] = []
            for mc in raw_modulo_cfs:
                if mc["sector_a"] == sid:
                    sec["modulo_conflicts"].append({
                        "other_label": label_lkp.get(mc["sector_b"], mc["sector_b"]),
                        "modulo":      mc["modulo"],
                    })
                elif mc["sector_b"] == sid:
                    sec["modulo_conflicts"].append({
                        "other_label": label_lkp.get(mc["sector_a"], mc["sector_a"]),
                        "modulo":      mc["modulo"],
                    })

        all_cells  = [c for sec in sectors_out for c in sec["cells"]]
        has_intra  = any(s["status"] in ("intra", "warn_pci") for s in sectors_out)
        has_modulo = any(s["has_modulo_conflict"] for s in sectors_out)
        site_color = SITE_COLOR_INTRA if has_intra else SITE_COLOR_OK
        has_nr     = any(s["generation"] == "NR" for s in sectors_out)

        gnodeb_id = gnodeb_id_map.get(str(site_id)) if gnodeb_id_map else None
        sites_data.append({
            "lat":                 float(slat),
            "lon":                 float(slon),
            "site_id":             site_id,
            "gnodeb_id":           gnodeb_id,
            "site_color":          site_color,
            "has_intra":           has_intra,
            "has_modulo_conflict": has_modulo,
            "has_conflict":        False,
            "has_nr":              has_nr,
            "sectors":             sectors_out,
            "cells":               all_cells,
        })

    return sites_data
