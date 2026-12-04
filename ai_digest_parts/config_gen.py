# -*- coding: utf-8 -*-
"""sing-box 配置生成模块（适配 sing-box 1.14+，纯 IPv4 稳定 TUN / 秒拒国外模式 / Clash API）"""

import json
import os
import uuid


def generate_config(
    node,
    mode="global",
    listen_port=7890,
    enable_tun=False,
    clash_api_port=9090,
    cache_db_path=None,
) -> dict:
    proxy_outbound = node.to_singbox_outbound(tag="proxy")
    direct_outbound = {"type": "direct", "tag": "direct"}
    outbounds = [proxy_outbound, direct_outbound]

    inbounds = [
        {
            "type": "mixed",
            "tag": "mixed-in",
            "listen": "127.0.0.1",
            "listen_port": listen_port,
        }
    ]

    if enable_tun:
        inbounds.insert(
            0,
            {
                "type": "tun",
                "tag": "tun-in",
                "interface_name": f"sb-tun-{uuid.uuid4().hex[:4]}",
                "address": ["172.19.0.1/30"],
                "auto_route": True,
                "strict_route": True,
                "stack": "gvisor",
            },
        )

    dns_servers = [
        {"tag": "remote-dns", "type": "tls", "server": "8.8.8.8", "detour": "proxy"},
        {"tag": "local-dns", "type": "local"},
    ]

    if mode == "rule":
        dns = {
            "servers": dns_servers,
            "rules": [
                {"rule_set": ["geosite-cn"], "action": "route", "server": "local-dns"},
            ],
            "final": "remote-dns",
            "strategy": "ipv4_only",
        }
    elif mode == "overseas":
        # 1) DNS 层：使用 predefined NXDOMAIN 秒拒国内域名与 .cn，绝不触发静默 drop，浏览器瞬间报错
        dns = {
            "servers": dns_servers,
            "rules": [
                {"rule_set": ["geosite-cn"], "action": "predefined", "rcode": "NXDOMAIN"},
                {"domain_suffix": [".cn"], "action": "predefined", "rcode": "NXDOMAIN"},
            ],
            "final": "remote-dns",
            "strategy": "ipv4_only",
        }
    else:
        dns = {
            "servers": dns_servers,
            "final": "remote-dns",
            "strategy": "ipv4_only",
        }

    base_rules = [
        {"action": "sniff"},
        {"protocol": "dns", "action": "hijack-dns"},
        {"ip_is_private": True, "action": "route", "outbound": "direct"},
        {"ip_version": 6, "action": "reject", "method": "default", "no_drop": True},
    ]

    geosite_cn_rs = {
        "type": "remote",
        "tag": "geosite-cn",
        "format": "binary",
        "url": "https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs",
        "http_client": "rule-download",
        "update_interval": "1d",
    }
    geoip_cn_rs = {
        "type": "remote",
        "tag": "geoip-cn",
        "format": "binary",
        "url": "https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs",
        "http_client": "rule-download",
        "update_interval": "1d",
    }

    http_clients = []
    if mode == "global":
        route = {
            "default_domain_resolver": "local-dns",
            "rules": base_rules,
            "final": "proxy",
            "auto_detect_interface": True,
        }
    elif mode == "overseas":
        # 2) 路由层：no_drop=True 强制发 TCP RST / ICMP Unreachable，禁止超过50次后静默丢包导致浏览器转圈
        http_clients = [{"tag": "rule-download", "detour": "proxy"}]
        reject_rule = {"action": "reject", "method": "default", "no_drop": True}
        route = {
            "default_domain_resolver": "local-dns",
            "default_http_client": "rule-download",
            "rules": base_rules
            + [
                {"rule_set": ["geosite-cn"], **reject_rule},
                {"domain_suffix": [".cn"], **reject_rule},
                {"rule_set": ["geoip-cn"], **reject_rule},
            ],
            "rule_set": [geosite_cn_rs, geoip_cn_rs],
            "final": "proxy",
            "auto_detect_interface": True,
        }
    else:
        http_clients = [{"tag": "rule-download", "detour": "proxy"}]
        route = {
            "default_domain_resolver": "local-dns",
            "default_http_client": "rule-download",
            "rules": base_rules
            + [
                {"rule_set": ["geosite-cn"], "action": "route", "outbound": "direct"},
                {"rule_set": ["geoip-cn"], "action": "route", "outbound": "direct"},
            ],
            "rule_set": [geosite_cn_rs, geoip_cn_rs],
            "final": "proxy",
            "auto_detect_interface": True,
        }

    config = {
        "$schema": "https://sing-box.sagernet.org/schema.json",
        "log": {"level": "info", "timestamp": True},
        "dns": dns,
        "inbounds": inbounds,
        "outbounds": outbounds,
        "route": route,
    }

    if http_clients:
        config["http_clients"] = http_clients

    experimental = {}
    if cache_db_path:
        experimental["cache_file"] = {"enabled": True, "path": cache_db_path}
    if clash_api_port:
        experimental["clash_api"] = {
            "external_controller": f"127.0.0.1:{int(clash_api_port)}",
            "default_mode": "global" if mode == "global" else "rule",
        }
    if experimental:
        config["experimental"] = experimental

    return config


def save_config(config: dict, filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)
