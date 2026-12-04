# -*- coding: utf-8 -*-
"""SingBox Client 主界面（适配 Windows 高 DPI 4K，支持 TUN 稳定模式 / 国外屏蔽中国IP模式 / 配置导入导出 / Clash API 面板）"""

import ctypes
import os
import sys


def enable_high_dpi():
    if sys.platform == "win32":
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            try:
                ctypes.windll.shcore.SetProcessDpiAwareness(1)
            except Exception:
                try:
                    ctypes.windll.user32.SetProcessDPIAware()
                except Exception:
                    pass


enable_high_dpi()


def is_admin() -> bool:
    """检查当前是否具有 Windows 管理员权限"""
    try:
        return ctypes.windll.shell32.IsUserAnAdmin() != 0
    except Exception:
        return False


def restart_as_admin():
    """以管理员身份重新启动客户端（唤起 Windows UAC 授权）"""
    pythonw = r"C:\Users\tyh\AppData\Local\Programs\Python\Python315\pythonw.exe"
    if not os.path.exists(pythonw):
        pythonw = sys.executable
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.pyw")
    base_dir = os.path.dirname(script)
    ret = ctypes.windll.shell32.ShellExecuteW(
        None, "runas", pythonw, f'"{script}"', base_dir, 1
    )
    if ret > 32:
        sys.exit(0)


import json
import subprocess
import threading
import urllib.parse
import webbrowser
from datetime import datetime
import tkinter as tk
from tkinter import ttk, messagebox, scrolledtext, filedialog

from node_parser import Node, parse_multiple_urls, NodeStore
from config_gen import generate_config, save_config
from sb_manager import SingBoxManager
from updater import check_latest_version, compare_versions, download_singbox
from sysproxy import set_proxy, unset_proxy


class AddNodeDialog(tk.Toplevel):
    """添加节点对话框"""

    def __init__(self, parent, scale=1.0):
        super().__init__(parent)
        self.scale = scale
        self.title("添加 Hysteria2 节点")

        w = int(580 * self.scale)
        h = int(540 * self.scale)
        self.geometry(f"{w}x{h}")
        self.resizable(False, False)
        self.transient(parent)
        self.grab_set()
        self.result = []

        self._build_ui()

        self.update_idletasks()
        x = parent.winfo_x() + (parent.winfo_width() - self.winfo_width()) // 2
        y = parent.winfo_y() + (parent.winfo_height() - self.winfo_height()) // 2
        self.geometry(f"+{x}+{y}")

    def _build_ui(self):
        pad_m = int(12 * self.scale)
        pad_s = int(6 * self.scale)

        url_frame = ttk.LabelFrame(self, text="  通过链接导入（支持多行批量导入）  ", padding=pad_m)
        url_frame.pack(fill="x", padx=pad_m, pady=(pad_m, pad_s))

        self.url_text = scrolledtext.ScrolledText(
            url_frame, height=4, width=50,
            font=("Consolas", 10), wrap="word"
        )
        self.url_text.pack(fill="x", pady=(0, pad_s))
        self.url_text.insert("1.0", "# 每行粘贴一个 hysteria2:// 或 hy2:// 链接")

        btn_row = ttk.Frame(url_frame)
        btn_row.pack(fill="x")
        ttk.Button(btn_row, text="📋 从剪贴板粘贴", command=self._paste_clipboard).pack(side="left")
        ttk.Button(btn_row, text="✅ 解析并导入", command=self._import_urls).pack(side="right")

        ttk.Separator(self, orient="horizontal").pack(fill="x", padx=pad_m, pady=pad_s)

        manual_frame = ttk.LabelFrame(self, text="  手动添加  ", padding=pad_m)
        manual_frame.pack(fill="x", padx=pad_m, pady=(0, pad_s))

        fields = [
            ("名称:", "name_var", "（可选，节点备注名）"),
            ("服务器:", "server_var", ""),
            ("端口:", "port_var", ""),
            ("密码:", "password_var", ""),
            ("SNI:", "sni_var", "（可选）"),
        ]
        for label_text, var_name, hint in fields:
            row = ttk.Frame(manual_frame)
            row.pack(fill="x", pady=int(3 * self.scale))
            ttk.Label(row, text=label_text, width=7, anchor="e").pack(side="left")
            var = tk.StringVar()
            setattr(self, var_name, var)
            entry = ttk.Entry(row, textvariable=var, width=32)
            entry.pack(side="left", padx=(int(6 * self.scale), 0), fill="x", expand=True)
            if hint:
                ttk.Label(row, text=hint, foreground="gray").pack(side="left", padx=(int(6 * self.scale), 0))

        self.port_var.set("443")

        self.insecure_var = tk.BooleanVar()
        ttk.Checkbutton(
            manual_frame, text="跳过证书验证 (insecure)", variable=self.insecure_var
        ).pack(anchor="w", pady=(int(6 * self.scale), 0))

        btn_frame = ttk.Frame(self)
        btn_frame.pack(fill="x", padx=pad_m, pady=(pad_s, pad_m))
        ttk.Button(btn_frame, text="手动添加", command=self._add_manual).pack(side="right", padx=(int(6 * self.scale), 0))
        ttk.Button(btn_frame, text="取消", command=self.destroy).pack(side="right")

    def _paste_clipboard(self):
        try:
            text = self.clipboard_get()
            self.url_text.delete("1.0", "end")
            self.url_text.insert("1.0", text)
        except tk.TclError:
            messagebox.showinfo("提示", "剪贴板为空或无法读取", parent=self)

    def _import_urls(self):
        text = self.url_text.get("1.0", "end").strip()
        lines = [l for l in text.splitlines() if l.strip() and not l.strip().startswith("#")]
        if not lines:
            messagebox.showwarning("提示", "请输入至少一个 Hysteria2 链接", parent=self)
            return

        nodes, errors = parse_multiple_urls("\n".join(lines))

        msg_parts = []
        if nodes:
            msg_parts.append(f"成功导入 {len(nodes)} 个节点")
        if errors:
            err_lines = "\n".join(f"  • {url}: {err}" for url, err in errors)
            msg_parts.append(f"失败 {len(errors)} 个:\n{err_lines}")

        if nodes:
            self.result = nodes
            messagebox.showinfo("导入结果", "\n".join(msg_parts), parent=self)
            self.destroy()
        elif errors:
            messagebox.showerror("导入失败", "\n".join(msg_parts), parent=self)

    def _add_manual(self):
        server = self.server_var.get().strip()
        if not server:
            messagebox.showwarning("提示", "请输入服务器地址", parent=self)
            return
        try:
            port = int(self.port_var.get().strip())
        except ValueError:
            messagebox.showwarning("提示", "端口必须是数字", parent=self)
            return

        node = Node(
            name=self.name_var.get().strip(),
            server=server,
            port=port,
            password=self.password_var.get().strip(),
            sni=self.sni_var.get().strip(),
            insecure=self.insecure_var.get(),
        )
        self.result = [node]
        self.destroy()


class App:
    """SingBox Client 主应用"""

    APP_TITLE = "SingBox Client"
    DEFAULT_PORT = 7890
    DEFAULT_CLASH_PORT = 9090

    def __init__(self):
        self.root = tk.Tk()
        self.has_admin = is_admin()

        title_suffix = " [管理员模式]" if self.has_admin else ""
        self.root.title(f"{self.APP_TITLE}{title_suffix}")

        dpi = self.root.winfo_fpixels("1i")
        self.scale = max(1.0, dpi / 96.0)

        base_w = int(1020 * self.scale)
        base_h = int(650 * self.scale)
        min_w = int(880 * self.scale)
        min_h = int(520 * self.scale)
        self.root.geometry(f"{base_w}x{base_h}")
        self.root.minsize(min_w, min_h)

        # 路径
        self.base_dir = os.path.dirname(os.path.abspath(__file__))
        self.data_dir = os.path.join(self.base_dir, "data")
        self.bin_dir = os.path.join(self.base_dir, "bin")
        self.config_path = os.path.join(self.data_dir, "config.json")
        self.custom_config_path = os.path.join(self.data_dir, "custom_config.json")
        self.cache_db_path = os.path.join(self.data_dir, "cache.db")
        os.makedirs(self.data_dir, exist_ok=True)
        os.makedirs(self.bin_dir, exist_ok=True)

        # 核心组件
        self.node_store = NodeStore(os.path.join(self.data_dir, "nodes.json"))
        self.sb_manager = SingBoxManager(self.bin_dir)
        self.running = False
        self._sysproxy_applied = False

        # 设置
        self.settings_path = os.path.join(self.data_dir, "settings.json")
        self.settings = self._load_settings()

        # 构建 UI
        self._setup_styles()
        self._build_ui()
        self._refresh_node_list()
        self._update_config_mode_ui()

        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self.root.after(500, self._start_update_check)

    def _load_settings(self) -> dict:
        defaults = {
            "mode": "global",
            "port": self.DEFAULT_PORT,
            "tun": False,
            "use_custom_config": False,
            "clash_port": self.DEFAULT_CLASH_PORT,
        }
        if os.path.exists(self.settings_path):
            try:
                with open(self.settings_path, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                defaults.update(loaded)
            except Exception:
                pass
        return defaults

    def _save_settings(self):
        try:
            with open(self.settings_path, "w", encoding="utf-8") as f:
                json.dump(self.settings, f, indent=2, ensure_ascii=False)
        except Exception:
            pass

    def _setup_styles(self):
        style = ttk.Style()
        if "vista" in style.theme_names():
            style.theme_use("vista")
        elif "winnative" in style.theme_names():
            style.theme_use("winnative")

        style.configure("TLabel", font=("Microsoft YaHei UI", 9))
        style.configure("Status.TLabel", font=("Microsoft YaHei UI", 9))
        style.configure("Title.TLabel", font=("Microsoft YaHei UI", 10, "bold"))
        style.configure("Treeview", font=("Microsoft YaHei UI", 9), rowheight=int(26 * self.scale))
        style.configure("Treeview.Heading", font=("Microsoft YaHei UI", 9, "bold"))

    def _build_ui(self):
        pad_h = int(10 * self.scale)
        pad_v = int(6 * self.scale)

        # === 顶部工具栏第一行：核心启停与运行参数 ===
        toolbar = ttk.Frame(self.root, padding=(pad_h, pad_v))
        toolbar.pack(fill="x")

        btn_font = ("Microsoft YaHei UI", 10, "bold")
        btn_px = int(14 * self.scale)
        btn_py = int(4 * self.scale)

        self.start_btn = tk.Button(
            toolbar, text="▶ 启动", font=btn_font,
            bg="#2ecc71", fg="white", activebackground="#27ae60", activeforeground="white",
            relief="flat", bd=0, padx=btn_px, pady=btn_py, cursor="hand2",
            command=self._start
        )
        self.start_btn.pack(side="left")

        self.stop_btn = tk.Button(
            toolbar, text="⏹ 停止", font=btn_font,
            bg="#e0e0e0", fg="#888888", activebackground="#c0392b", activeforeground="white",
            relief="flat", bd=0, padx=btn_px, pady=btn_py, state="disabled", cursor="arrow",
            command=self._stop
        )
        self.stop_btn.pack(side="left", padx=(int(8 * self.scale), 0))

        ttk.Separator(toolbar, orient="vertical").pack(side="left", fill="y", padx=int(10 * self.scale))

        ttk.Label(toolbar, text="模式:").pack(side="left")
        self.mode_var = tk.StringVar(value=self.settings.get("mode", "global"))
        self.mode_combo = ttk.Combobox(
            toolbar, textvariable=self.mode_var, values=["global", "rule", "overseas"],
            state="readonly", width=9
        )
        self.mode_combo.pack(side="left", padx=(int(4 * self.scale), 0))
        self.mode_combo.bind("<<ComboboxSelected>>", self._on_mode_change)

        self.mode_hint = ttk.Label(toolbar, text="", foreground="gray")
        self.mode_hint.pack(side="left", padx=(int(4 * self.scale), 0))
        self._update_mode_hint()

        ttk.Separator(toolbar, orient="vertical").pack(side="left", fill="y", padx=int(10 * self.scale))

        self.tun_var = tk.BooleanVar(value=self.settings.get("tun", False))
        self.tun_check = ttk.Checkbutton(
            toolbar, text="TUN 虚拟网卡 (防WebRTC)", variable=self.tun_var, command=self._on_tun_toggle
        )
        self.tun_check.pack(side="left")

        ttk.Separator(toolbar, orient="vertical").pack(side="left", fill="y", padx=int(10 * self.scale))

        ttk.Label(toolbar, text="端口:").pack(side="left")
        self.port_var = tk.StringVar(value=str(self.settings.get("port", self.DEFAULT_PORT)))
        self.port_entry = ttk.Entry(toolbar, textvariable=self.port_var, width=6)
        self.port_entry.pack(side="left", padx=(int(4 * self.scale), 0))

        # === 顶部工具栏第二行：配置导入导出 / 编辑 / 重载 / Clash 面板 ===
        toolbar2 = ttk.Frame(self.root, padding=(pad_h, 0, pad_h, pad_v))
        toolbar2.pack(fill="x")

        gap = int(6 * self.scale)
        ttk.Button(toolbar2, text="📥 导入配置", command=self._import_config).pack(side="left")
        ttk.Button(toolbar2, text="📤 导出配置", command=self._export_config).pack(side="left", padx=(gap, 0))
        ttk.Button(toolbar2, text="✏️ 编辑当前配置", command=self._edit_config).pack(side="left", padx=(gap, 0))
        ttk.Button(toolbar2, text="🔄 一键重载", command=self._reload).pack(side="left", padx=(gap, 0))
        ttk.Button(toolbar2, text="🌐 打开面板 (分流监控)", command=self._open_dashboard).pack(side="left", padx=(gap, 0))

        ttk.Separator(toolbar2, orient="vertical").pack(side="left", fill="y", padx=int(10 * self.scale))

        self.config_mode_label = ttk.Label(toolbar2, text="", style="Status.TLabel")
        self.config_mode_label.pack(side="left")

        self.switch_managed_btn = ttk.Button(
            toolbar2, text="切回托管模式", command=self._switch_to_managed
        )
        self.switch_managed_btn.pack(side="left", padx=(gap, 0))

        # === 主体区域 (PanedWindow) ===
        paned = ttk.PanedWindow(self.root, orient="horizontal")
        paned.pack(fill="both", expand=True, padx=pad_h, pady=(int(4 * self.scale), 0))

        # --- 左侧：节点列表 ---
        left_inner = ttk.Frame(paned, width=int(300 * self.scale))
        paned.add(left_inner, weight=1)

        ttk.Label(left_inner, text="节点列表", style="Title.TLabel").pack(anchor="w", pady=(0, int(4 * self.scale)))

        tree_frame = ttk.Frame(left_inner)
        tree_frame.pack(fill="both", expand=True)

        columns = ("name", "server", "port")
        self.node_tree = ttk.Treeview(tree_frame, columns=columns, show="headings", height=15, selectmode="browse")
        self.node_tree.heading("name", text="名称")
        self.node_tree.heading("server", text="服务器")
        self.node_tree.heading("port", text="端口")
        self.node_tree.column("name", width=int(100 * self.scale), minwidth=int(60 * self.scale))
        self.node_tree.column("server", width=int(140 * self.scale), minwidth=int(80 * self.scale))
        self.node_tree.column("port", width=int(55 * self.scale), minwidth=int(40 * self.scale))

        scrollbar = ttk.Scrollbar(tree_frame, orient="vertical", command=self.node_tree.yview)
        self.node_tree.configure(yscrollcommand=scrollbar.set)
        self.node_tree.pack(side="left", fill="both", expand=True)
        scrollbar.pack(side="right", fill="y")

        btn_frame = ttk.Frame(left_inner)
        btn_frame.pack(fill="x", pady=(int(6 * self.scale), 0))
        ttk.Button(btn_frame, text="➕ 添加节点", command=self._add_node).pack(side="left")
        ttk.Button(btn_frame, text="➖ 删除节点", command=self._remove_node).pack(side="left", padx=(int(6 * self.scale), 0))

        # --- 右侧：日志 ---
        right_frame = ttk.Frame(paned)
        paned.add(right_frame, weight=2)

        ttk.Label(right_frame, text="运行日志", style="Title.TLabel").pack(anchor="w", pady=(0, int(4 * self.scale)))

        self.log_text = scrolledtext.ScrolledText(
            right_frame, height=20, state="disabled",
            font=("Consolas", 10), bg="#1e1e1e", fg="#d4d4d4",
            insertbackground="white", wrap="word"
        )
        self.log_text.pack(fill="both", expand=True)

        log_btn_frame = ttk.Frame(right_frame)
        log_btn_frame.pack(fill="x", pady=(int(6 * self.scale), 0))
        ttk.Button(log_btn_frame, text="🗑 清空日志", command=self._clear_log).pack(side="right")

        # === 底部状态栏 ===
        status_frame = ttk.Frame(self.root, padding=(pad_h, int(6 * self.scale)))
        status_frame.pack(fill="x")

        self.status_label = ttk.Label(status_frame, text="● 未连接", foreground="gray", style="Status.TLabel")
        self.status_label.pack(side="left")

        self.version_label = ttk.Label(status_frame, text="", foreground="gray", style="Status.TLabel")
        self.version_label.pack(side="right")

    def _update_mode_hint(self):
        mode = self.mode_var.get()
        hints = {
            "global": "（全局代理）",
            "rule": "（分流模式）",
            "overseas": "（国外模式·屏蔽中国IP）",
        }
        self.mode_hint.config(text=hints.get(mode, ""))
        if mode == "overseas":
            self.mode_hint.config(foreground="#c0392b")
        else:
            self.mode_hint.config(foreground="gray")

    def _update_config_mode_ui(self):
        use_custom = bool(self.settings.get("use_custom_config", False)) and os.path.exists(self.custom_config_path)
        if not os.path.exists(self.custom_config_path) and self.settings.get("use_custom_config"):
            self.settings["use_custom_config"] = False
            self._save_settings()
            use_custom = False

        if use_custom:
            self.config_mode_label.config(
                text="配置: 自定义 (custom_config.json)", foreground="#d35400"
            )
            self.switch_managed_btn.config(state="normal")
        else:
            self.config_mode_label.config(
                text="配置: 托管模式 (自动生成)", foreground="#2980b9"
            )
            self.switch_managed_btn.config(state="disabled")

    def _on_mode_change(self, event=None):
        self._update_mode_hint()
        self.settings["mode"] = self.mode_var.get()
        self._save_settings()

    def _on_tun_toggle(self):
        want_tun = self.tun_var.get()
        if want_tun and not self.has_admin:
            if messagebox.askyesno(
                "需要管理员权限",
                "TUN 虚拟网卡模式需要在 Windows 驱动层创建虚拟网卡以接管整机网络并拦截 WebRTC 泄露。\n\n"
                "这需要以管理员身份运行客户端。\n\n是否立即以管理员身份重新启动？"
            ):
                self.settings["tun"] = True
                self._save_settings()
                restart_as_admin()
            else:
                self.tun_var.set(False)
                return

        self.settings["tun"] = self.tun_var.get()
        self._save_settings()
        state = "开启" if self.tun_var.get() else "关闭"
        self._log(f"TUN 虚拟网卡模式已{state}")

    # ========== 节点管理 ==========

    def _refresh_node_list(self):
        self.node_tree.delete(*self.node_tree.get_children())
        for node in self.node_store.get_all():
            self.node_tree.insert("", "end", iid=node.id, values=(
                node.display_name(), node.server, node.port
            ))

    def _add_node(self):
        dialog = AddNodeDialog(self.root, scale=self.scale)
        self.root.wait_window(dialog)
        if dialog.result:
            self.node_store.add_many(dialog.result)
            self._refresh_node_list()
            self._log(f"已添加 {len(dialog.result)} 个节点")

    def _remove_node(self):
        selected = self.node_tree.selection()
        if not selected:
            messagebox.showinfo("提示", "请先选择要删除的节点")
            return
        node_id = selected[0]
        node = self.node_store.get(node_id)
        if node and messagebox.askyesno("确认", f"确定删除节点「{node.display_name()}」吗？"):
            self.node_store.remove(node_id)
            self._refresh_node_list()
            self._log(f"已删除节点: {node.display_name()}")

    def _get_selected_node(self) -> Node | None:
        selected = self.node_tree.selection()
        if not selected:
            return None
        return self.node_store.get(selected[0])

    # ========== 配置导入 / 导出 / 编辑 / Clash API 解析 ==========

    def _get_active_config_path(self) -> str:
        if self.settings.get("use_custom_config") and os.path.exists(self.custom_config_path):
            return self.custom_config_path
        return self.config_path

    def _inspect_config_runtime(self, cfg_path: str) -> tuple[int | None, bool]:
        """从配置文件中解析混合代理端口和是否开启了 TUN"""
        proxy_port = None
        has_tun = False
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            for inb in data.get("inbounds", []):
                if not isinstance(inb, dict):
                    continue
                t = inb.get("type")
                if t == "tun":
                    has_tun = True
                elif t in ("mixed", "http", "socks") and proxy_port is None:
                    lp = inb.get("listen_port")
                    if lp:
                        proxy_port = int(lp)
        except Exception:
            pass
        return proxy_port, has_tun

    def _get_clash_api_info(self) -> tuple[str | None, int | None, str]:
        """从当前生效的配置中提取 Clash API 的 host, port, secret"""
        cfg_path = self._get_active_config_path()
        if not os.path.exists(cfg_path):
            return "127.0.0.1", int(self.settings.get("clash_port", self.DEFAULT_CLASH_PORT)), ""

        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            clash_api = data.get("experimental", {}).get("clash_api", {})
            ctrl = (clash_api.get("external_controller") or "").strip()
            secret = clash_api.get("secret") or ""
            if not ctrl:
                return None, None, secret
            if ":" in ctrl:
                host, port_s = ctrl.rsplit(":", 1)
                host = host.strip("[]")
                if not host or host in ("0.0.0.0", "::"):
                    host = "127.0.0.1"
                return host, int(port_s), secret
        except Exception:
            pass
        return None, None, ""

    def _import_config(self):
        open_path = filedialog.askopenfilename(
            title="导入 sing-box 配置文件 (config.json)",
            filetypes=[("JSON 配置文件", "*.json"), ("所有文件", "*.*")],
        )
        if not open_path:
            return

        try:
            with open(open_path, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:
            messagebox.showerror("JSON 格式错误", f"无法解析所选配置文件：\n{e}")
            return

        if self.sb_manager.binary_exists():
            ok, msg = self.sb_manager.check_config(open_path)
            if not ok:
                messagebox.showerror("sing-box 核心校验失败", f"错误信息：\n\n{msg}")
                return

        with open(self.custom_config_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)

        self.settings["use_custom_config"] = True
        self._save_settings()
        self._update_config_mode_ui()
        self._log(f"✅ 已导入自定义配置: {os.path.basename(open_path)}（已切换为自定义模式）")

        if self.running:
            if messagebox.askyesno("导入成功", "已切换为「自定义配置模式」。\n\nsing-box 正在运行中，是否立即重载新配置使其生效？"):
                self._reload()
        else:
            messagebox.showinfo("导入成功", "已保存为自定义配置并切换为「自定义配置模式」。\n点击「▶ 启动」即可使用。")

    def _export_config(self):
        use_custom = self.settings.get("use_custom_config") and os.path.exists(self.custom_config_path)
        data = None

        if use_custom:
            try:
                with open(self.custom_config_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception as e:
                messagebox.showerror("读取失败", f"无法读取自定义配置：\n{e}")
                return
        else:
            node = self._get_selected_node()
            if node:
                try:
                    port = int(self.port_var.get().strip())
                except ValueError:
                    port = self.DEFAULT_PORT
                data = generate_config(
                    node,
                    mode=self.mode_var.get(),
                    listen_port=port,
                    enable_tun=self.tun_var.get(),
                    clash_api_port=int(self.settings.get("clash_port", self.DEFAULT_CLASH_PORT)),
                    cache_db_path="cache.db",
                )
            elif os.path.exists(self.config_path):
                try:
                    with open(self.config_path, "r", encoding="utf-8") as f:
                        data = json.load(f)
                except Exception as e:
                    messagebox.showerror("读取失败", str(e))
                    return
            else:
                messagebox.showwarning("提示", "请先在左侧选择一个节点（或先启动一次），再导出 config.json。")
                return

        save_path = filedialog.asksaveasfilename(
            title="导出 sing-box 配置",
            defaultextension=".json",
            initialfile="config.json",
            filetypes=[("JSON 配置文件", "*.json"), ("所有文件", "*.*")],
        )
        if not save_path:
            return

        try:
            with open(save_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
            self._log(f"📤 配置已导出至: {save_path}")
            messagebox.showinfo("导出成功", f"配置已导出至：\n{save_path}")
        except Exception as e:
            messagebox.showerror("导出失败", str(e))

    def _edit_config(self):
        use_custom = self.settings.get("use_custom_config") and os.path.exists(self.custom_config_path)

        if not use_custom:
            node = self._get_selected_node()
            if node:
                try:
                    port = int(self.port_var.get().strip())
                except ValueError:
                    port = self.DEFAULT_PORT
                cfg = generate_config(
                    node,
                    mode=self.mode_var.get(),
                    listen_port=port,
                    enable_tun=self.tun_var.get(),
                    clash_api_port=int(self.settings.get("clash_port", self.DEFAULT_CLASH_PORT)),
                    cache_db_path=self.cache_db_path,
                )
                save_config(cfg, self.custom_config_path)
            elif os.path.exists(self.config_path):
                with open(self.config_path, "r", encoding="utf-8") as src, open(self.custom_config_path, "w", encoding="utf-8") as dst:
                    dst.write(src.read())
            else:
                messagebox.showwarning("提示", "当前既没有自定义配置，也没有选中节点。\n请先选择一个节点，或直接导入 config.json。")
                return

            self.settings["use_custom_config"] = True
            self._save_settings()
            self._update_config_mode_ui()
            self._log("✏️ 已将当前配置转为「自定义配置模式」并打开编辑；保存后点击「🔄 一键重载」即可生效。")

        try:
            os.startfile(self.custom_config_path)
        except Exception:
            subprocess.Popen(["notepad.exe", self.custom_config_path])

    def _switch_to_managed(self):
        if not self.settings.get("use_custom_config"):
            return
        self.settings["use_custom_config"] = False
        self._save_settings()
        self._update_config_mode_ui()
        self._log("🔁 已切回「托管模式」（根据左侧节点与顶部选项自动生成配置）")

        if self.running:
            if self._get_selected_node():
                if messagebox.askyesno("切回托管模式", "已切回托管模式。\n\n是否立即使用托管模式配置重载 sing-box？"):
                    self._reload()
            else:
                messagebox.showinfo("提示", "已切回托管模式。请在左侧选中节点后，点击「🔄 一键重载」切换生效。")

    def _open_dashboard(self):
        if not self.running:
            messagebox.showinfo("提示", "sing-box 尚未启动，请先启动后再打开控制面板查看分流与连接。")
            return

        host, port, secret = self._get_clash_api_info()
        if not host or not port:
            messagebox.showwarning(
                "未启用 Clash API",
                "当前运行配置中未找到 experimental.clash_api.external_controller。\n\n"
                "如需使用面板，请在自定义配置中加入：\n"
                '"experimental": {\n  "clash_api": {\n    "external_controller": "127.0.0.1:9090"\n  }\n}'
            )
            return

        params = {
            "protocol": "http",
            "hostname": host,
            "port": str(port),
        }
        if secret:
            params["secret"] = secret
        url = f"https://board.zash.run.place/#/setup?{urllib.parse.urlencode(params)}"
        self._log(f"🌐 正在打开控制面板 (Clash API: http://{host}:{port})")
        webbrowser.open(url)

    # ========== 启动 / 停止 / 重载 ==========

    def _prepare_active_config(self) -> tuple[str | None, int | None, bool, str, str]:
        """校验并准备当前要运行的配置。
        返回: (config_path, proxy_port, enable_tun, status_tag, display_target)
        失败时 config_path 为 None
        """
        if not self.sb_manager.binary_exists():
            messagebox.showerror("错误", "找不到 sing-box.exe，请先通过版本检查下载")
            return None, None, False, "", ""

        use_custom = self.settings.get("use_custom_config") and os.path.exists(self.custom_config_path)

        if use_custom:
            proxy_port, need_tun = self._inspect_config_runtime(self.custom_config_path)
            if need_tun and not self.has_admin:
                if messagebox.askyesno(
                    "需要管理员权限",
                    "当前自定义配置包含 TUN 虚拟网卡 (type: tun)，需要管理员权限才能启动。\n\n是否以管理员身份重新启动客户端？"
                ):
                    restart_as_admin()
                return None, None, False, "", ""

            ok, msg = self.sb_manager.check_config(self.custom_config_path)
            if not ok:
                self._log(f"❌ 自定义配置校验失败:\n{msg}")
                messagebox.showerror("配置校验失败", f"sing-box check 未通过：\n\n{msg}")
                return None, None, False, "", ""

            tag = "TUN·自定义" if need_tun else "自定义"
            return self.custom_config_path, proxy_port, need_tun, tag, "custom_config.json"

        # 托管模式
        node = self._get_selected_node()
        if not node:
            messagebox.showwarning("提示", "请先在左侧选择一个节点")
            return None, None, False, "", ""

        enable_tun = self.tun_var.get()
        if enable_tun and not self.has_admin:
            if messagebox.askyesno(
                "需要管理员权限",
                "TUN 虚拟网卡模式需要在驱动层创建虚拟网卡，当前未获取管理员权限。\n\n是否以管理员身份重新启动客户端？"
            ):
                self.settings["tun"] = True
                self._save_settings()
                restart_as_admin()
            return None, None, False, "", ""

        try:
            port = int(self.port_var.get().strip())
        except ValueError:
            messagebox.showwarning("提示", "端口必须是数字")
            return None, None, False, "", ""

        mode = self.mode_var.get()
        clash_port = int(self.settings.get("clash_port", self.DEFAULT_CLASH_PORT))
        self.settings["port"] = port
        self.settings["mode"] = mode
        self.settings["tun"] = enable_tun
        self._save_settings()

        config = generate_config(
            node,
            mode=mode,
            listen_port=port,
            enable_tun=enable_tun,
            clash_api_port=clash_port,
            cache_db_path=self.cache_db_path,
        )
        save_config(config, self.config_path)

        ok, msg = self.sb_manager.check_config(self.config_path)
        if not ok:
            self._log(f"❌ 生成配置校验失败:\n{msg}")
            messagebox.showerror("配置校验失败", f"sing-box check 未通过：\n\n{msg}")
            return None, None, False, "", ""

        mode_names = {
            "global": "全局",
            "rule": "分流",
            "overseas": "国外·禁CN",
        }
        mode_text = mode_names.get(mode, mode)
        tag = f"TUN·{mode_text}" if enable_tun else mode_text
        return self.config_path, port, enable_tun, tag, node.display_name()

    def _launch_with_prepared(self, cfg_path: str, proxy_port: int | None, enable_tun: bool, tag: str, target_name: str):
        tun_str = "TUN 虚拟网卡 (gvisor 栈·全流量接管+防WebRTC)" if enable_tun else "系统代理模式"
        self._log(f"配置校验通过: [{tag}] {target_name}, 模式={tun_str}")

        try:
            self.sb_manager.start(
                cfg_path,
                on_output=self._on_sb_output,
                on_exit=self._on_sb_exit,
            )
        except Exception as e:
            self._log(f"❌ 启动失败: {e}")
            messagebox.showerror("启动失败", str(e))
            return

        # 关键修复：开启 TUN 时不设置 Windows 系统代理，避免与 TUN 冲突或断流
        if enable_tun:
            try:
                unset_proxy()
            except Exception:
                pass
            self._sysproxy_applied = False
            if proxy_port:
                self._log(f"ℹ️ TUN 模式已接管整机流量，系统代理保持关闭（本地端口 {proxy_port} 仍可手动使用）")
        elif proxy_port:
            try:
                set_proxy("127.0.0.1", proxy_port)
                self._sysproxy_applied = True
                self._log(f"✅ 系统代理已设置: 127.0.0.1:{proxy_port}")
            except Exception as e:
                self._sysproxy_applied = False
                self._log(f"⚠️ 设置系统代理失败: {e}")
        else:
            self._sysproxy_applied = False
            self._log("ℹ️ 当前配置未包含 mixed/http/socks 本地监听端口，跳过设置系统代理")

        self.running = True
        self._update_ui_state()
        self.status_label.config(text=f"● 已连接 [{tag}] - {target_name}", foreground="#2ecc71")
        self._log(f"✅ sing-box 已启动 ({tun_str})")

    def _start(self):
        cfg_path, proxy_port, enable_tun, tag, target_name = self._prepare_active_config()
        if not cfg_path:
            return
        self._launch_with_prepared(cfg_path, proxy_port, enable_tun, tag, target_name)

    def _stop(self):
        self.sb_manager.stop()

        if self._sysproxy_applied:
            try:
                unset_proxy()
                self._log("✅ 系统代理已取消")
            except Exception as e:
                self._log(f"⚠️ 取消系统代理失败: {e}")
        self._sysproxy_applied = False

        self.running = False
        self._update_ui_state()
        self.status_label.config(text="● 未连接", foreground="gray")
        self._log("⏹ sing-box 已停止")

    def _reload(self):
        """先校验新配置，通过后再无缝重启 sing-box"""
        cfg_path, proxy_port, enable_tun, tag, target_name = self._prepare_active_config()
        if not cfg_path:
            return

        if self.running:
            self._log("🔄 正在重载 sing-box 配置...")
            self.sb_manager.stop()
            if self._sysproxy_applied:
                try:
                    unset_proxy()
                except Exception:
                    pass
                self._sysproxy_applied = False
            self.running = False

        self._launch_with_prepared(cfg_path, proxy_port, enable_tun, tag, target_name)

    def _update_ui_state(self):
        if self.running:
            self.start_btn.config(bg="#e0e0e0", fg="#888888", state="disabled", cursor="arrow")
            self.stop_btn.config(bg="#e74c3c", fg="white", state="normal", cursor="hand2")
            self.tun_check.config(state="disabled")
        else:
            self.start_btn.config(bg="#2ecc71", fg="white", state="normal", cursor="hand2")
            self.stop_btn.config(bg="#e0e0e0", fg="#888888", state="disabled", cursor="arrow")
            self.tun_check.config(state="normal")

    def _on_sb_output(self, line: str):
        self.root.after(0, self._log, line)

    def _on_sb_exit(self, returncode: int):
        def handle():
            if self.running:
                self._log(f"⚠️ sing-box 进程异常退出 (code={returncode})")
                self.running = False
                self._update_ui_state()
                self.status_label.config(text="● 异常断开", foreground="#e74c3c")
                if self._sysproxy_applied:
                    try:
                        unset_proxy()
                    except Exception:
                        pass
                    self._sysproxy_applied = False
        self.root.after(0, handle)

    # ========== 日志 ==========

    def _log(self, message: str):
        timestamp = datetime.now().strftime("%H:%M:%S")
        self.log_text.config(state="normal")
        self.log_text.insert("end", f"[{timestamp}] {message}\n")
        self.log_text.see("end")
        self.log_text.config(state="disabled")

    def _clear_log(self):
        self.log_text.config(state="normal")
        self.log_text.delete("1.0", "end")
        self.log_text.config(state="disabled")

    # ========== 版本检查 ==========

    def _start_update_check(self):
        self._log("正在检查 sing-box 版本...")
        threading.Thread(target=self._check_update_worker, daemon=True).start()

    def _check_update_worker(self):
        current_ver = self.sb_manager.get_version()
        latest_info = check_latest_version()
        self.root.after(0, self._show_update_result, current_ver, latest_info)

    def _show_update_result(self, current_ver, latest_info):
        if latest_info:
            latest_ver = latest_info["version"]
            self.version_label.config(text=f"sing-box 最新: v{latest_ver}")
        else:
            self._log("⚠️ 无法获取 sing-box 最新版本信息（网络错误）")
            if current_ver:
                self.version_label.config(text=f"sing-box 当前: v{current_ver}")
            return

        if not current_ver:
            self._log("⚠️ 未检测到 sing-box")
            if messagebox.askyesno(
                "sing-box 未找到",
                f"未检测到 sing-box.exe\n最新版本: v{latest_ver}\n\n是否立即下载？",
            ):
                self._download_update(latest_info)
        else:
            self._log(f"当前 sing-box 版本: v{current_ver}")
            cmp = compare_versions(current_ver, latest_ver)
            if cmp < 0:
                self._log(f"🆕 发现新版本: v{latest_ver}")
                if messagebox.askyesno(
                    "sing-box 更新",
                    f"当前版本: v{current_ver}\n最新版本: v{latest_ver}\n\n是否更新到最新版本？",
                ):
                    self._download_update(latest_info)
            else:
                self._log(f"✅ sing-box 已是最新版本 (v{current_ver})")
                self.version_label.config(text=f"sing-box v{current_ver} (最新)")

    def _download_update(self, latest_info):
        url = latest_info.get("download_url")
        version = latest_info["version"]
        if not url:
            messagebox.showerror("错误", "未找到适用于当前系统的下载链接")
            return

        self._log(f"开始下载 sing-box v{version}...")
        self.start_btn.config(state="disabled")

        def do_download():
            try:
                def on_progress(downloaded, total):
                    if total > 0:
                        pct = downloaded * 100 // total
                        self.root.after(0, self._log, f"下载进度: {pct}% ({downloaded // 1024}KB / {total // 1024}KB)")

                download_singbox(self.bin_dir, url, on_progress=on_progress)
                self.root.after(0, self._on_download_done, version, None)
            except Exception as e:
                self.root.after(0, self._on_download_done, version, str(e))

        threading.Thread(target=do_download, daemon=True).start()

    def _on_download_done(self, version, error):
        if error:
            self._log(f"❌ 下载失败: {error}")
            messagebox.showerror("下载失败", error)
        else:
            self._log(f"✅ sing-box v{version} 下载完成！")
            self.version_label.config(text=f"sing-box v{version} (最新)")
            messagebox.showinfo("下载完成", f"sing-box v{version} 已下载并安装到 bin/ 目录")

        if not self.running:
            self.start_btn.config(state="normal")

    # ========== 窗口关闭 ==========

    def _on_close(self):
        if self.running:
            if not messagebox.askyesno("确认退出", "sing-box 正在运行，确定要退出吗？\n退出将停止代理并取消系统代理设置。"):
                return
            self._stop()
        self.root.destroy()

    def run(self):
        self.root.mainloop()
