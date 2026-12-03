# -*- coding: utf-8 -*-
"""MKV 播放器 —— 第一阶段：基础播放（仅 Windows、仅 MKV）

依赖：PySide6、python-mpv，以及放在本文件同目录的 libmpv-2.dll（或 mpv-2.dll）。
用法：py main.py [文件.mkv]
"""
import locale
import os
import sys
import time

from PySide6.QtCore import Qt, QTimer, Signal
from PySide6.QtGui import QCursor, QKeySequence, QShortcut
from PySide6.QtWidgets import (QApplication, QFileDialog, QHBoxLayout, QLabel,
                               QMainWindow, QMenu, QMessageBox, QPushButton,
                               QSlider, QStyle, QVBoxLayout, QWidget)

APP_TITLE = "MKV 播放器"
SEEK_STEP = 5      # 左右键快进/快退秒数
VOLUME_STEP = 5    # 上下键/滚轮音量步进

QSS = """
QMainWindow, QWidget#controls { background: #1b1b1b; }
QLabel { color: #d0d0d0; font-size: 13px; }
QPushButton { background: transparent; color: #e0e0e0; border: none;
              font-size: 18px; padding: 2px 8px; }
QPushButton:hover { color: #ffffff; background: #333333; }
QSlider::groove:horizontal { height: 4px; background: #444444; border-radius: 2px; }
QSlider::sub-page:horizontal { background: #3d9be9; border-radius: 2px; }
QSlider::handle:horizontal { background: #ffffff; width: 10px; margin: -4px 0;
                             border-radius: 5px; }
QMenu { background: #262626; color: #dddddd; border: 1px solid #444444; }
QMenu::item { padding: 5px 24px; }
QMenu::item:selected { background: #3d9be9; }
QMenu::separator { height: 1px; background: #444444; margin: 4px 8px; }
"""

# mpv 侧按键（视频区获得焦点时由 mpv 接收）
MPV_KEYS = {
    "SPACE": "toggle_pause", "LEFT": "back", "RIGHT": "forward",
    "UP": "vol_up", "DOWN": "vol_down", "ESC": "esc", "ENTER": "fullscreen",
    "f": "fullscreen", "m": "mute", "Ctrl+o": "open",
    "WHEEL_UP": "vol_up", "WHEEL_DOWN": "vol_down",
    "MBTN_LEFT": "click", "MBTN_LEFT_DBL": "dbl", "MBTN_RIGHT": "menu",
}
# Qt 侧按键（控制条等 Qt 控件获得焦点时由 Qt 接收）
QT_KEYS = {
    "Space": "toggle_pause", "Left": "back", "Right": "forward",
    "Up": "vol_up", "Down": "vol_down", "Esc": "esc", "Return": "fullscreen",
    "Enter": "fullscreen", "F": "fullscreen", "M": "mute", "Ctrl+O": "open",
}


def app_dir():
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def load_mpv():
    """把 DLL 所在目录加入搜索路径后再 import mpv。"""
    dirs = [app_dir()]
    if getattr(sys, "frozen", False):
        dirs.append(os.path.dirname(sys.executable))
    for d in dirs:
        os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
        if hasattr(os, "add_dll_directory"):
            try:
                os.add_dll_directory(d)
            except OSError:
                pass
    import mpv
    return mpv


def fmt_time(seconds):
    s = int(max(0, seconds))
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def is_mkv(path):
    return bool(path) and str(path).lower().endswith(".mkv")


class ClickSlider(QSlider):
    """点击即跳转、可拖动的水平滑块。"""
    scrubbed = Signal(int)   # 拖动/点击过程中
    released = Signal(int)   # 松开鼠标

    def __init__(self, maximum):
        super().__init__(Qt.Horizontal)
        self.setRange(0, maximum)
        self.setFocusPolicy(Qt.NoFocus)
        self.dragging = False

    def _value_at(self, event):
        return QStyle.sliderValueFromPosition(
            self.minimum(), self.maximum(), int(event.position().x()),
            max(1, self.width()))

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            self.dragging = True
            v = self._value_at(e)
            self.setValue(v)
            self.scrubbed.emit(v)
            e.accept()

    def mouseMoveEvent(self, e):
        if self.dragging:
            v = self._value_at(e)
            self.setValue(v)
            self.scrubbed.emit(v)

    def mouseReleaseEvent(self, e):
        if self.dragging and e.button() == Qt.LeftButton:
            self.dragging = False
            self.released.emit(self._value_at(e))


class Player(QMainWindow):
    # mpv 事件线程 -> Qt 主线程
    sig_time = Signal(float)
    sig_duration = Signal(float)
    sig_pause = Signal(bool)
    sig_path = Signal(str)
    sig_key = Signal(str)

    def __init__(self, mpv_module):
        super().__init__()
        self.setWindowTitle(APP_TITLE)
        self.resize(1024, 640)
        self.setMinimumSize(480, 320)
        self.setAcceptDrops(True)

        self.duration = 0.0
        self.has_file = False
        self.last_dir = ""
        self._menu_open = False
        self._last_pos = QCursor.pos()
        self._last_move = time.monotonic()

        self._build_ui()
        self._create_mpv(mpv_module)
        self._wire_signals()

        self.click_timer = QTimer(self)
        self.click_timer.setSingleShot(True)
        self.click_timer.timeout.connect(self.toggle_pause)

        self.idle_timer = QTimer(self)
        self.idle_timer.timeout.connect(self._idle_tick)
        self.idle_timer.start(200)

    # ---------------------------------------------------------- 界面
    def _build_ui(self):
        central = QWidget()
        root = QVBoxLayout(central)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        self.video = QWidget()
        self.video.setAttribute(Qt.WA_NativeWindow)
        self.video.setAttribute(Qt.WA_DontCreateNativeSiblings)
        self.video.setStyleSheet("background: black;")
        root.addWidget(self.video, 1)

        self.controls = QWidget()
        self.controls.setObjectName("controls")
        col = QVBoxLayout(self.controls)
        col.setContentsMargins(10, 4, 10, 6)
        col.setSpacing(2)

        self.seek = ClickSlider(1000)
        self.seek.setFixedHeight(16)
        self.seek.scrubbed.connect(self._seek_scrub)
        self.seek.released.connect(self._seek_release)
        col.addWidget(self.seek)

        row = QHBoxLayout()
        row.setSpacing(4)
        self.btn_play = self._button("▶", self.toggle_pause)
        self.lbl_time = QLabel("00:00:00 / 00:00:00")
        self.btn_mute = self._button("🔊", self.toggle_mute)
        self.vol = ClickSlider(100)
        self.vol.setValue(100)
        self.vol.setFixedWidth(100)
        self.vol.scrubbed.connect(self._set_volume)
        self.vol.released.connect(self._set_volume)
        self.btn_fs = self._button("⛶", self.toggle_fullscreen)
        row.addWidget(self.btn_play)
        row.addWidget(self.lbl_time)
        row.addStretch(1)
        row.addWidget(self.btn_mute)
        row.addWidget(self.vol)
        row.addWidget(self.btn_fs)
        col.addLayout(row)

        root.addWidget(self.controls)
        self.setCentralWidget(central)

        for seq, action in QT_KEYS.items():
            sc = QShortcut(QKeySequence(seq), self)
            sc.activated.connect(lambda a=action: self.on_key(a))

    def _button(self, text, slot):
        b = QPushButton(text)
        b.setFocusPolicy(Qt.NoFocus)
        b.setCursor(Qt.PointingHandCursor)
        b.clicked.connect(lambda checked=False: slot())
        return b

    # ---------------------------------------------------------- mpv
    def _create_mpv(self, mpv_module):
        self.mpv = mpv_module.MPV(
            wid=int(self.video.winId()),
            vo="gpu",
            hwdec="auto-safe",
            keep_open=True,
            idle=True,
            osd_level=0,
            osd_font="Microsoft YaHei",
            osd_font_size=32,
            input_default_bindings=False,
            input_vo_keyboard=True,
            cursor_autohide=1000,
            cursor_autohide_fs_only=True,
        )

        @self.mpv.property_observer("time-pos")
        def _(name, value):
            if value is not None:
                self.sig_time.emit(float(value))

        @self.mpv.property_observer("duration")
        def _(name, value):
            self.sig_duration.emit(float(value) if value else 0.0)

        @self.mpv.property_observer("pause")
        def _(name, value):
            self.sig_pause.emit(bool(value))

        @self.mpv.property_observer("path")
        def _(name, value):
            self.sig_path.emit(value or "")

        for key, action in MPV_KEYS.items():
            self._bind(key, action)

    def _bind(self, key, action):
        try:
            @self.mpv.on_key_press(key)
            def _():
                self.sig_key.emit(action)
        except Exception as e:  # 个别按键名不被识别时不影响启动
            print(f"绑定按键 {key} 失败: {e}", file=sys.stderr)

    def _wire_signals(self):
        self.sig_time.connect(self._on_time)
        self.sig_duration.connect(self._on_duration)
        self.sig_pause.connect(self._on_pause)
        self.sig_path.connect(self._on_path)
        self.sig_key.connect(self.on_key)

    def _try(self, fn, *args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as e:
            print(f"mpv 调用失败: {e}", file=sys.stderr)
            return None

    # ---------------------------------------------------------- 事件槽
    def _on_time(self, t):
        if not self.seek.dragging and self.duration > 0:
            self.seek.setValue(int(t / self.duration * 1000))
        if not self.seek.dragging:
            self.lbl_time.setText(f"{fmt_time(t)} / {fmt_time(self.duration)}")

    def _on_duration(self, d):
        self.duration = d

    def _on_pause(self, paused):
        playing = self.has_file and not paused
        self.btn_play.setText("⏸" if playing else "▶")

    def _on_path(self, path):
        if path and not is_mkv(path):
            self._try(self.mpv.command, "stop")
            QMessageBox.warning(self, APP_TITLE, "本播放器只支持 MKV 文件。")
            return
        self.has_file = bool(path)
        if path:
            self.setWindowTitle(f"{os.path.basename(path)} - {APP_TITLE}")
            self.last_dir = os.path.dirname(path)
            self._on_pause(bool(self._try(lambda: self.mpv.pause)))
        else:
            self.setWindowTitle(APP_TITLE)
            self.duration = 0.0
            self.seek.setValue(0)
            self.lbl_time.setText("00:00:00 / 00:00:00")
            self.btn_play.setText("▶")

    def _seek_scrub(self, v):
        if self.duration > 0:
            self.lbl_time.setText(
                f"{fmt_time(v / 1000 * self.duration)} / {fmt_time(self.duration)}")

    def _seek_release(self, v):
        if self.duration > 0:
            self._try(self.mpv.seek, v / 1000 * self.duration, "absolute")

    def _set_volume(self, v):
        self._try(setattr, self.mpv, "volume", v)
        self.vol.setValue(v)

    # ---------------------------------------------------------- 动作
    def on_key(self, action):
        if action == "toggle_pause":
            self.toggle_pause()
        elif action == "back":
            self._seek_rel(-SEEK_STEP)
        elif action == "forward":
            self._seek_rel(SEEK_STEP)
        elif action == "vol_up":
            self._volume_rel(VOLUME_STEP)
        elif action == "vol_down":
            self._volume_rel(-VOLUME_STEP)
        elif action == "mute":
            self.toggle_mute()
        elif action == "fullscreen":
            self.toggle_fullscreen()
        elif action == "esc":
            if self.isFullScreen():
                self.toggle_fullscreen()
        elif action == "open":
            self.open_dialog()
        elif action == "click":
            self.click_timer.start(250)      # 等待是否为双击
        elif action == "dbl":
            self.click_timer.stop()
            self.toggle_fullscreen()
        elif action == "menu":
            self.show_menu()

    def toggle_pause(self):
        if not self.has_file:
            self.open_dialog()
            return
        self._try(setattr, self.mpv, "pause", not self.mpv.pause)

    def _seek_rel(self, seconds):
        if self.has_file:
            self._try(self.mpv.seek, seconds, "relative")

    def _volume_rel(self, delta):
        v = max(0, min(100, int(round(self.mpv.volume or 0)) + delta))
        self._set_volume(v)
        self._try(self.mpv.show_text, f"音量 {v}%", 800)

    def toggle_mute(self):
        muted = not bool(self.mpv.mute)
        self._try(setattr, self.mpv, "mute", muted)
        self.btn_mute.setText("🔇" if muted else "🔊")

    def toggle_fullscreen(self):
        if self.isFullScreen():
            self.showNormal()
            self.controls.show()
        else:
            self.showFullScreen()

    def open_dialog(self):
        path, _ = QFileDialog.getOpenFileName(
            self, "打开 MKV 文件", self.last_dir, "MKV 视频 (*.mkv)")
        if path:
            self.open_path(path)

    def open_path(self, path):
        path = os.path.normpath(path)
        if not is_mkv(path):
            QMessageBox.warning(self, APP_TITLE, "本播放器只支持 MKV 文件。")
            return
        if not os.path.isfile(path):
            QMessageBox.warning(self, APP_TITLE, f"找不到文件：\n{path}")
            return
        self._try(self.mpv.play, path)
        self._try(setattr, self.mpv, "pause", False)

    # ---------------------------------------------------------- 右键菜单
    @staticmethod
    def _track_label(t):
        parts = [f"#{t.get('id')}"]
        if t.get("title"):
            parts.append(str(t["title"]))
        if t.get("lang"):
            parts.append(f"[{t['lang']}]")
        if t.get("codec"):
            parts.append(f"({t['codec']})")
        return " ".join(parts).replace("&", "&&")

    def show_menu(self):
        self._menu_open = True
        menu = QMenu(self)
        menu.addAction("打开文件…\tCtrl+O", self.open_dialog)
        menu.addAction("播放 / 暂停\t空格", self.toggle_pause)
        menu.addAction("全屏\tEnter", self.toggle_fullscreen)
        menu.addSeparator()

        tracks = self._try(lambda: list(self.mpv.track_list)) or []
        audio = menu.addMenu("音轨")
        subs = menu.addMenu("字幕")
        speed = menu.addMenu("播放速度")

        for t in tracks:
            if t.get("type") == "audio":
                a = audio.addAction(self._track_label(t))
                a.setCheckable(True)
                a.setChecked(bool(t.get("selected")))
                a.triggered.connect(
                    lambda checked=False, i=t["id"]: self._try(
                        setattr, self.mpv, "aid", i))
        if audio.isEmpty():
            audio.setEnabled(False)

        off = subs.addAction("关闭字幕")
        off.triggered.connect(
            lambda checked=False: self._try(setattr, self.mpv, "sid", "no"))
        subs.addSeparator()
        for t in tracks:
            if t.get("type") == "sub":
                a = subs.addAction(self._track_label(t))
                a.setCheckable(True)
                a.setChecked(bool(t.get("selected")))
                a.triggered.connect(
                    lambda checked=False, i=t["id"]: self._try(
                        setattr, self.mpv, "sid", i))

        current = self._try(lambda: float(self.mpv.speed)) or 1.0
        for s in (0.5, 0.75, 1.0, 1.25, 1.5, 2.0):
            a = speed.addAction(f"{s}x")
            a.setCheckable(True)
            a.setChecked(abs(current - s) < 0.01)
            a.triggered.connect(
                lambda checked=False, v=s: self._try(
                    setattr, self.mpv, "speed", v))

        menu.addSeparator()
        menu.addAction("退出", self.close)
        menu.exec(QCursor.pos())
        self._menu_open = False

    # ---------------------------------------------------------- 全屏时自动隐藏控制条
    def _idle_tick(self):
        pos = QCursor.pos()
        now = time.monotonic()
        if pos != self._last_pos:
            self._last_pos = pos
            self._last_move = now
            if self.isFullScreen() and self.controls.isHidden():
                self.controls.show()
        elif (self.isFullScreen() and self.controls.isVisible()
              and not self._menu_open and not self.controls.underMouse()
              and now - self._last_move > 2.5):
            self.controls.hide()

    # ---------------------------------------------------------- 拖放 / 关闭
    def dragEnterEvent(self, e):
        urls = e.mimeData().urls()
        if urls and is_mkv(urls[0].toLocalFile()):
            e.acceptProposedAction()

    def dropEvent(self, e):
        urls = e.mimeData().urls()
        if urls:
            self.open_path(urls[0].toLocalFile())

    def closeEvent(self, e):
        self.idle_timer.stop()
        self._try(self.mpv.terminate)
        super().closeEvent(e)


def main():
    app = QApplication(sys.argv)
    locale.setlocale(locale.LC_NUMERIC, "C")   # libmpv 要求数字区域设置为 C
    app.setStyleSheet(QSS)

    try:
        mpv_module = load_mpv()
        window = Player(mpv_module)
    except Exception as e:
        QMessageBox.critical(
            None, "无法启动",
            "初始化 libmpv 失败。\n\n"
            "请确认 libmpv-2.dll（64 位）与 main.py 放在同一目录，"
            "并已执行：py -m pip install -r requirements.txt\n\n"
            f"详细错误：{e}")
        return 1

    window.show()
    if len(sys.argv) > 1:
        QTimer.singleShot(200, lambda: window.open_path(sys.argv[1]))
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
