"""Private library examples and end-to-end checks against an isolated Go store."""

import json

ARTICLE_WRITES = {"createArticle", "updateArticle"}
ARTICLE_REQUEST_BYTES = 6 << 20
_FOLDER = {"name": "烘焙资料", "parentId": "", "version": 0}


def _text(value, **formats):
    return {"type": "text", "text": value, **formats}


def _content(note):
    return json.dumps(
        [
            {"type": "heading", "children": [_text("产地与批次")]},
            {"type": "paragraph", "children": [_text(note), _text("云南试验田", bold=True)]},
            {
                "type": "table",
                "children": [
                    {
                        "type": "row",
                        "children": [
                            {"type": "cell", "children": [_text("烘焙工厂")]},
                            {"type": "cell", "children": [_text("东区"), _text("Lot04", italic=True)]},
                        ],
                    }
                ],
            },
        ],
        ensure_ascii=False,
    )


_ARTICLE = {"title": "咖啡豆答疑", "content": _content("样品来自"), "folderId": "", "version": 0}
EXAMPLES = {
    "createFolder": _FOLDER,
    "updateFolder": dict(_FOLDER, name="门店资料", version=1),
    "deleteFolder": {"version": 1},
    "createArticle": _ARTICLE,
    "updateArticle": dict(_ARTICLE, title="咖啡豆批次答疑", version=1),
    "deleteArticle": {"version": 1},
    "searchKnowledge": {"query": "云南 工厂 lot04"},
}
PARAMS = {
    **{op: {"id": "replace-with-folder-id"} for op in ("updateFolder", "deleteFolder")},
    **{op: {"id": "replace-with-article-id"} for op in ("article", "updateArticle", "deleteArticle")},
}


def check(run):
    call = run.call
    query = EXAMPLES["searchKnowledge"]
    for actor in ("orders", "buyer"):
        call("knowledge", actor, expect=403)
        call("searchKnowledge", actor, body=query, expect=403)
    call("createFolder", "sales", body=_FOLDER, expect=403)
    folder = call("createFolder", body=_FOLDER)
    parent = {"id": folder["id"]}
    renamed = call("updateFolder", args=parent, body=EXAMPLES["updateFolder"])
    assert renamed["name"] == EXAMPLES["updateFolder"]["name"] and renamed["version"] == 2
    child = call("createFolder", body=dict(_FOLDER, parentId=folder["id"]))
    loop = dict(_FOLDER, version=2, parentId=child["id"])
    call("updateFolder", args=parent, body=loop, expect=400)
    call("deleteFolder", args=parent, body={"version": 2}, expect=409)

    # Both writes exceed the ordinary 64 KiB JSON limit, as a pasted image might.
    draft = dict(_ARTICLE, folderId=child["id"], content=_content("A" * 65536))
    call("createArticle", "sales", body=draft, expect=403)
    doc = call("createArticle", body=draft)
    item = {"id": doc["id"]}
    assert call("article", "sales", args=item) == doc
    assert "content" not in next(a for a in call("knowledge")["articles"] if a["id"] == doc["id"])
    call("article", "orders", args=item, expect=403)
    call("deleteFolder", args={"id": child["id"]}, body={"version": 1}, expect=409)
    hits = call("searchKnowledge", "sales", body=query)["hits"]
    assert len(hits) == 1 and hits[0]["id"] == doc["id"] and "content" not in hits[0]
    assert "东区Lot04" in hits[0]["snippet"] and "工厂" in hits[0]["snippet"]
    invalid = dict(draft, content='[{"type":"image","src":"data:image/jpeg;base64,AA=="}]')
    call("createArticle", body=invalid, expect=400)
    edit = dict(draft, version=1, content=draft["content"].replace("Lot04", "Lot07"))
    call("updateArticle", "sales", args=item, body=edit, expect=403)
    assert call("updateArticle", args=item, body=edit)["version"] == 2
    call("updateArticle", args=item, body=edit, expect=409)
    assert not call("searchKnowledge", body=query)["hits"]
    call("deleteArticle", args=item, body={"version": 1}, expect=409)
    assert call("deleteArticle", args=item, body={"version": 2}) == item
    call("article", args=item, expect=404)
    call("deleteFolder", args={"id": child["id"]}, body={"version": 1})
    assert call("deleteFolder", args=parent, body={"version": 2}) == parent
