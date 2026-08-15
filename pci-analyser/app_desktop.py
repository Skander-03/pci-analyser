"""
PCI Analyser -- Lanceur bureau (PyInstaller)
Double-clic sur l'exe -> serveur FastAPI local + fenetre de controle (ouvrir
le navigateur, gerer les projets, quitter). Le navigateur ne s'ouvre que sur
clic explicite du bouton "Ouvrir dans le navigateur".
"""
import json
import multiprocessing
import os
import socket
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

# En build PyInstaller windowed (console=False), Windows ne fournit aucun
# stdout/stderr au process -- ils valent None. Or uvicorn (et logging.config
# .dictConfig) appellent .isatty() dessus au demarrage et plantent avec
# "AttributeError: 'NoneType' object has no attribute 'isatty'". On les
# remplace par un flux nul avant tout import de uvicorn/logging.
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w")

APP_TITLE   = "PCI Analyser"
APP_VERSION = "5.0"


def _base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).parent


def _resource_path(name: str) -> Path:
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    else:
        base = Path(__file__).parent
    return base / name


LOG_FILE  = _base_dir() / "pci_analyser_error.log"
ICON_PATH = _resource_path("icon.ico")

_server_error: list = []


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_for_server(port: int, timeout: float = 30.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if _server_error:
            return False
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def _run_server(port: int) -> None:
    try:
        os.environ["ALLOWED_ORIGINS"] = f"http://127.0.0.1:{port},http://localhost:{port}"
        import uvicorn
        from main import app
        uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", log_config=None)
    except Exception:
        err = traceback.format_exc()
        _server_error.append(err)
        try:
            LOG_FILE.write_text(err, encoding="utf-8")
        except OSError:
            pass


def _show_error(msg: str) -> None:
    try:
        LOG_FILE.write_text(msg, encoding="utf-8")
    except OSError:
        pass
    try:
        import tkinter as tk
        import tkinter.messagebox as mb
        root = tk.Tk()
        root.withdraw()
        mb.showerror(f"{APP_TITLE} - Erreur de démarrage", msg + f"\n\nDétail dans : {LOG_FILE}")
        root.destroy()
    except Exception:
        pass


# ── Clients HTTP légers vers l'API locale ────────────────────────────────────

def _api_get(base_url: str, path: str, token: str):
    req = urllib.request.Request(f"{base_url}{path}", headers={"X-Local-Token": token})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))


def _api_delete(base_url: str, path: str, token: str) -> None:
    req = urllib.request.Request(
        f"{base_url}{path}", method="DELETE", headers={"X-Local-Token": token}
    )
    urllib.request.urlopen(req, timeout=10)


def _api_post(base_url: str, path: str, token: str, body: dict | None = None):
    data = json.dumps(body or {}).encode() if body is not None else b""
    req = urllib.request.Request(
        f"{base_url}{path}", data=data, method="POST",
        headers={"X-Local-Token": token, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))


def _api_patch(base_url: str, path: str, token: str, body: dict):
    data = json.dumps(body).encode()
    req = urllib.request.Request(
        f"{base_url}{path}", data=data, method="PATCH",
        headers={"X-Local-Token": token, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))


def _current_project_name(base_url: str, token: str):
    try:
        proj = _api_get(base_url, "/api/projects/current", token)
        return proj.get("name") if proj else None
    except Exception:
        return None


# ── Palette ───────────────────────────────────────────────────────────────────

class _Pal:
    BG        = "#0B0F18"
    SURFACE   = "#111620"
    ELEV      = "#18202E"
    HOVER     = "#1E283A"
    BORDER    = "#2E3D5C"
    ACCENT    = "#3D82D4"
    ACCENT_HI = "#4E96E8"
    ACCENT_DIM= "#1C3A60"
    OK        = "#28A96B"
    WARN      = "#C9882A"
    DANGER    = "#CC4040"
    DANGER_HI = "#E05555"
    DANGER_BG = "#2A1414"
    TEXT      = "#DDE5F5"
    TEXT_SEC  = "#7E8EA8"
    TEXT_MUT  = "#4A5870"
    SEP       = "#1C2535"


# ── Fenetre principale ────────────────────────────────────────────────────────

class ControlPanel:
    def __init__(self, base_url: str, token: str, port: int):
        import tkinter as tk
        from tkinter import messagebox, ttk

        self.base_url   = base_url
        self.token      = token
        self.tk         = tk
        self.ttk        = ttk
        self.messagebox = messagebox
        P = _Pal

        root = tk.Tk()
        root.title(APP_TITLE)
        root.configure(bg=P.BG)
        root.geometry("380x300")
        root.minsize(380, 300)
        root.resizable(False, False)
        root.protocol("WM_DELETE_WINDOW", self._quit)
        if ICON_PATH.exists():
            try:
                root.iconbitmap(default=str(ICON_PATH))
            except Exception:
                pass
        self.root = root

        # ── En-tête ──────────────────────────────────────────────────────────
        header = tk.Frame(root, bg=P.BG)
        header.pack(fill="x", padx=28, pady=(28, 0))

        tk.Label(
            header, text=APP_TITLE,
            bg=P.BG, fg=P.TEXT, font=("Segoe UI", 20, "bold"),
        ).pack(anchor="w")
        tk.Label(
            header, text="Analyse & résolution de conflits PCI · 4G / 5G",
            bg=P.BG, fg=P.TEXT_SEC, font=("Segoe UI", 8),
        ).pack(anchor="w", pady=(2, 0))

        # Filet accent sous le titre
        tk.Frame(root, bg=P.ACCENT, height=2).pack(fill="x", padx=28, pady=(14, 0))

        # ── Statut serveur ────────────────────────────────────────────────────
        status_bar = tk.Frame(root, bg=P.SURFACE)
        status_bar.pack(fill="x", padx=28, pady=(10, 0))

        dot_c = tk.Canvas(status_bar, width=8, height=8, bg=P.SURFACE, highlightthickness=0)
        dot_c.pack(side="left", padx=(10, 0), pady=8)
        dot_c.create_oval(0, 0, 8, 8, fill=P.OK, outline="")

        tk.Label(
            status_bar, text=f"Serveur actif  ·  127.0.0.1:{port}",
            bg=P.SURFACE, fg=P.TEXT_SEC, font=("Segoe UI", 8),
        ).pack(side="left", padx=(8, 0))

        tk.Label(
            status_bar, text=f"v{APP_VERSION}",
            bg=P.SURFACE, fg=P.TEXT_MUT, font=("Segoe UI", 8),
        ).pack(side="right", padx=(0, 10))

        # ── Boutons principaux ────────────────────────────────────────────────
        btns = tk.Frame(root, bg=P.BG)
        btns.pack(fill="x", padx=28, pady=(18, 0))

        self._make_button(
            btns, "Ouvrir dans le navigateur", self._open_browser,
            bg=P.ACCENT, fg="white", hover_bg=P.ACCENT_HI,
        ).pack(fill="x", pady=(0, 8))

        self._make_button(
            btns, "Gérer les projets", self._open_projects,
            bg=P.ELEV, fg=P.TEXT, hover_bg=P.HOVER, border=P.BORDER,
        ).pack(fill="x")

        # ── Pied ──────────────────────────────────────────────────────────────
        tk.Frame(root, bg=P.BG).pack(fill="both", expand=True)

        self.status_lbl = tk.Label(
            root, text="", font=("Segoe UI", 8), bg=P.BG, fg=P.TEXT_MUT,
        )
        self.status_lbl.pack(pady=(0, 4))

        footer = tk.Frame(root, bg=P.BG)
        footer.pack(fill="x", padx=28, pady=(0, 20))
        self._make_button(
            footer, "Quitter", self._quit,
            bg=P.BG, fg=P.DANGER, hover_bg=P.DANGER_BG, hover_fg=P.DANGER_HI,
            border=P.DANGER, pad_y=6, font=("Segoe UI", 9),
        ).pack(fill="x")

    def _make_button(self, parent, text, command, *, bg, fg, hover_bg,
                     hover_fg=None, border=None, pad_y=10,
                     font=("Segoe UI", 10, "bold")):
        tk = self.tk
        btn = tk.Button(
            parent, text=text, command=command,
            bg=bg, fg=fg, activebackground=hover_bg, activeforeground=hover_fg or fg,
            font=font, relief="flat", bd=0, cursor="hand2",
            highlightthickness=1,
            highlightbackground=border or bg, highlightcolor=border or bg,
            padx=12, pady=pad_y,
        )
        btn.bind("<Enter>", lambda e: btn.config(bg=hover_bg, fg=hover_fg or fg))
        btn.bind("<Leave>", lambda e: btn.config(bg=bg, fg=fg))
        return btn

    def _open_browser(self):
        # Bouton "par défaut" : ouvre TOUJOURS la page d'accueil (menu Nouveau
        # projet / Ouvrir un projet), jamais un pid. Le frontend distingue page
        # d'accueil / page projet uniquement via la présence de ?pid=<id> dans
        # l'URL (voir _initApp() dans app-auth.js) : sans pid ici, on est donc
        # toujours redirigé vers l'accueil, quel que soit le dernier projet
        # actif. Seul le bouton "Ouvrir" de _open_projects() doit forcer un pid.
        import time as _t
        nonce = int(_t.time() * 1000)
        url = f"{self.base_url}/?t={self.token}&_={nonce}"
        webbrowser.open(url, new=2)

    def _set_status(self, msg: str, color: str | None = None):
        P = _Pal
        self.status_lbl.config(text=msg, fg=color or P.TEXT_MUT)
        self.root.after(4000, lambda: self.status_lbl.config(text=""))

    def _quit(self):
        name = _current_project_name(self.base_url, self.token)
        if name:
            if not self.messagebox.askyesno(
                APP_TITLE,
                f"Un projet est actif : « {name} ».\n\n"
                "Fermer PCI Analyser arrête le serveur local — l'onglet navigateur "
                "ne sera plus accessible jusqu'au prochain lancement.\n\n"
                "Quitter quand même ?",
                icon="warning", default="no",
            ):
                return
        self.root.destroy()
        os._exit(0)

    def _style_toplevel(self, win):
        P = _Pal
        ttk = self.ttk
        win.configure(bg=P.BG)
        style = ttk.Style(win)
        try:
            style.theme_use("clam")
        except Exception:
            pass
        style.configure(
            "P.Treeview",
            background=P.SURFACE, fieldbackground=P.SURFACE, foreground=P.TEXT,
            bordercolor=P.BORDER, borderwidth=0, rowheight=28,
            font=("Segoe UI", 9),
        )
        style.configure(
            "P.Treeview.Heading",
            background=P.ELEV, foreground=P.TEXT_SEC,
            borderwidth=0, font=("Segoe UI", 9, "bold"),
        )
        style.map("P.Treeview",
                  background=[("selected", P.ACCENT)],
                  foreground=[("selected", "white")])
        style.map("P.Treeview.Heading",
                  background=[("active", P.ELEV)])

    # ── Fenetre gestion projets ───────────────────────────────────────────────

    def _open_projects(self):
        tk          = self.tk
        ttk         = self.ttk
        messagebox  = self.messagebox
        P           = _Pal

        win = tk.Toplevel(self.root)
        win.title("Gérer les projets")
        win.geometry("560x460")
        win.minsize(500, 380)
        win.transient(self.root)
        if ICON_PATH.exists():
            try:
                win.iconbitmap(default=str(ICON_PATH))
            except Exception:
                pass
        self._style_toplevel(win)

        # ── En-tête fenêtre ──────────────────────────────────────────────────
        top = tk.Frame(win, bg=P.BG)
        top.pack(fill="x", padx=20, pady=(18, 0))

        tk.Label(
            top, text="Mes projets", bg=P.BG, fg=P.TEXT,
            font=("Segoe UI", 13, "bold"),
        ).pack(side="left")

        self._count_lbl = tk.Label(
            top, text="", bg=P.ACCENT_DIM, fg=P.ACCENT,
            font=("Segoe UI", 8, "bold"), padx=7, pady=2,
        )
        self._count_lbl.pack(side="left", padx=(10, 0))

        tk.Frame(win, bg=P.SEP, height=1).pack(fill="x", padx=20, pady=(12, 0))

        # ── Liste ────────────────────────────────────────────────────────────
        list_frame = tk.Frame(win, bg=P.BG)
        list_frame.pack(fill="both", expand=True, padx=20, pady=(10, 0))

        columns = ("name", "updated")
        tree = ttk.Treeview(
            list_frame, columns=columns, show="headings",
            selectmode="browse", style="P.Treeview",
        )
        tree.heading("name",    text="Nom du projet")
        tree.heading("updated", text="Dernière modification")
        tree.column("name",    width=320, stretch=True)
        tree.column("updated", width=160, stretch=False, anchor="center")

        sb = ttk.Scrollbar(list_frame, orient="vertical", command=tree.yview)
        tree.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        tree.pack(fill="both", expand=True)

        # Message centré quand la liste est vide
        empty_lbl = tk.Label(
            win, text="", bg=P.BG, fg=P.TEXT_MUT, font=("Segoe UI", 9),
        )
        empty_lbl.pack(pady=2)

        id_by_row: dict  = {}
        name_by_row: dict = {}

        def refresh():
            for row in tree.get_children():
                tree.delete(row)
            id_by_row.clear()
            name_by_row.clear()
            _update_buttons()
            try:
                projects = _api_get(self.base_url, "/api/projects", self.token)
            except (urllib.error.URLError, OSError, json.JSONDecodeError):
                empty_lbl.config(text="Impossible de contacter le serveur.")
                self._count_lbl.config(text="")
                return
            empty_lbl.config(text="")
            if not projects:
                self._count_lbl.config(text="0")
                empty_lbl.config(text="Aucun projet enregistré.")
                return
            self._count_lbl.config(text=str(len(projects)))
            for p in projects:
                updated = (p.get("updated_at") or "").replace("T", " ")[:16]
                row_id  = tree.insert("", "end", values=(p["name"], updated))
                id_by_row[row_id]   = p["id"]
                name_by_row[row_id] = p["name"]

        # ── Boutons d'action ─────────────────────────────────────────────────
        tk.Frame(win, bg=P.SEP, height=1).pack(fill="x", padx=20, pady=(10, 0))

        bar = tk.Frame(win, bg=P.BG)
        bar.pack(fill="x", padx=20, pady=(10, 18))

        def _make_bar_btn(text, cmd, *, danger=False, primary=False):
            if primary:
                cfg = dict(bg=P.ACCENT, fg="white", hover_bg=P.ACCENT_HI)
            elif danger:
                cfg = dict(bg=P.BG, fg=P.DANGER, hover_bg=P.DANGER_BG,
                           hover_fg=P.DANGER_HI, border=P.DANGER)
            else:
                cfg = dict(bg=P.ELEV, fg=P.TEXT, hover_bg=P.HOVER, border=P.BORDER)
            return self._make_button(
                bar, text, cmd,
                pad_y=6, font=("Segoe UI", 9), **cfg,
            )

        btn_refresh = _make_bar_btn("Actualiser", refresh)
        btn_refresh.pack(side="left", padx=(0, 6))

        btn_open    = _make_bar_btn("Ouvrir",    lambda: open_selected(),    primary=True)
        btn_open.pack(side="left", padx=(0, 6))

        btn_rename  = _make_bar_btn("Renommer",  lambda: rename_selected())
        btn_rename.pack(side="left", padx=(0, 6))

        btn_delete  = _make_bar_btn("Supprimer", lambda: delete_selected(),  danger=True)
        btn_delete.pack(side="right")

        # Désactivation visuelle des boutons contextuels quand rien n'est sélectionné
        _sel_btns = [btn_open, btn_rename, btn_delete]

        def _update_buttons(*_):
            has_sel = bool(tree.selection())
            for btn in _sel_btns:
                btn.config(state="normal" if has_sel else "disabled",
                           cursor="hand2" if has_sel else "arrow")

        tree.bind("<<TreeviewSelect>>", _update_buttons)

        # ── Actions ──────────────────────────────────────────────────────────

        def open_selected():
            sel = tree.selection()
            if not sel:
                return
            row_id     = sel[0]
            project_id = id_by_row.get(row_id)
            name       = name_by_row.get(row_id, "")
            # Activer le projet côté serveur (touche updated_at → devient "current")
            try:
                _api_post(self.base_url, f"/api/projects/{project_id}/activate", self.token)
            except (urllib.error.URLError, OSError):
                pass  # Non bloquant : le pid dans l'URL suffit si activate échoue
            # Nonce timestamp → le navigateur voit une URL unique à chaque clic
            # et ne peut pas réutiliser un onglet existant.
            import time as _t
            nonce = int(_t.time() * 1000)
            url = f"{self.base_url}/?t={self.token}&pid={project_id}&_={nonce}"
            webbrowser.open(url, new=2)
            self._set_status(f"Projet « {name} » ouvert dans le navigateur.")

        def rename_selected():
            sel = tree.selection()
            if not sel:
                return
            from tkinter import simpledialog
            row_id     = sel[0]
            project_id = id_by_row.get(row_id)
            current    = name_by_row.get(row_id, "")

            new_name = simpledialog.askstring(
                "Renommer le projet",
                f"Nouveau nom pour « {current} » :",
                initialvalue=current,
                parent=win,
            )
            if not new_name or new_name.strip() == current.strip():
                return
            new_name = new_name.strip()
            try:
                _api_patch(
                    self.base_url, f"/api/projects/{project_id}", self.token,
                    {"name": new_name, "description": ""},
                )
            except (urllib.error.URLError, OSError):
                messagebox.showerror(APP_TITLE, "Renommage impossible : serveur injoignable.")
                return
            refresh()
            self._set_status(f"Projet renommé en « {new_name} ».")

        def delete_selected():
            sel = tree.selection()
            if not sel:
                return
            row_id     = sel[0]
            project_id = id_by_row.get(row_id)
            name       = name_by_row.get(row_id, "")
            if not messagebox.askyesno(
                "Confirmer la suppression",
                f"Supprimer définitivement le projet\n« {name} » et tous ses fichiers ?",
                icon="warning", default="no",
            ):
                return
            try:
                _api_delete(self.base_url, f"/api/projects/{project_id}", self.token)
            except (urllib.error.URLError, OSError):
                messagebox.showerror(APP_TITLE, "Suppression impossible : serveur injoignable.")
                return
            refresh()

        tree.bind("<Double-Button-1>", lambda _e: open_selected())

        refresh()


def main() -> None:
    multiprocessing.freeze_support()

    port = _find_free_port()
    threading.Thread(target=_run_server, args=(port,), daemon=True).start()

    if not _wait_for_server(port, timeout=30):
        detail = _server_error[0] if _server_error else "Le serveur n'a pas répondu dans les 30 secondes."
        _show_error("Impossible de démarrer le serveur interne.\n\n" + detail)
        sys.exit(1)

    base_url = f"http://127.0.0.1:{port}"
    from config import LOCAL_TOKEN

    panel = ControlPanel(base_url, LOCAL_TOKEN, port)
    panel.root.mainloop()


if __name__ == "__main__":
    main()
