#!/usr/bin/env python3
"""训记 Open API 只读助手：train/food/body/template 四个安全连接。"""
import gzip, json, sys, urllib.request
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        raise RuntimeError("redirect refused")

ROUTES = {
    "train": ("custom.xunji-train", "https://trains.xunjiapp.cn/api_trains_for_llm_v2", ["trains.xunjiapp.cn"]),
    "food": ("custom.xunji-food", "https://eatings.xunjiapp.cn/open/food/query_gzip", ["eatings.xunjiapp.cn"]),
    "body": ("custom.xunji-body", "https://api.xunjiapp.cn/open/body/query_gzip", ["api.xunjiapp.cn"]),
    "template": ("custom.xunji-template", "https://trains.xunjiapp.cn/api_agent_templates_sync_for_llm_v2", ["trains.xunjiapp.cn"]),
}

def call(kind, payload):
    conn, url, hosts = ROUTES[kind]
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Accept-Encoding": "gzip"}, method="POST")
    add_surrogate_to_request(req, conn, allowed_hosts=hosts)
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=30) as r:
        raw = r.read()
        if r.headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        return json.loads(raw)

if __name__ == "__main__":
    kind = sys.argv[1]
    payload = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    print(json.dumps(call(kind, payload), ensure_ascii=False))
