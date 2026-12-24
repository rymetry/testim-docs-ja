"""parity 検出用の glossary + invariant pattern マスカー。

``scripts/lib/parity_glossary_mask.mjs`` の port。``docs/GLOSSARY.md`` と
``docs/INVARIANT_TOKENS.md`` を読み、用語集と invariant regex の和で segment
テキストをマスクする。マスク残差が「完全にカバーされた」状態か「未翻訳の英文
prose を含む」かを分類する。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, NamedTuple

_ROOT = Path(__file__).resolve().parents[4]
GLOSSARY_PATH: Path = _ROOT / "docs" / "GLOSSARY.md"
INVARIANT_PATH: Path = _ROOT / "docs" / "INVARIANT_TOKENS.md"


class _GlossaryTerm(NamedTuple):
    term: str
    folded: str
    pattern: re.Pattern[str]
    # 記号や日本語で始まるか終わる用語だけが持つ。その端には ``\b`` を付けない。
    edge_pattern: re.Pattern[str] | None


# **挿入順を保持する** glossary cache。JS `Set` は挿入順を維持するが Python
# `set` はハッシュ順 (PYTHONHASHSEED でランダム化) のため、``sort(key=len,
# reverse=True)`` の stable sort で同長タイ (例: "iOS" / "ios") の順序が
# 両 runtime で divergence する。挿入順を保つ `list` で保管することで
# mask record の順序が mjs と byte 一致する。
_glossary_cache: list[str] | None = None
_patterns_cache: list[dict[str, Any]] | None = None
# ``mask_segment_text`` が呼ぶ per-term regex compile を run 1 回に amortize
# するための cache。2788 glossary term × ``re.compile`` の per-call コストが
# PR #386 の ``python-fast`` gate で律速だったため module cache 化した
# (旧: 1 call ~30ms × N segments × many tests → ~30-60s 節約)。sort 順序は
# mask record の mjs 互換契約なので ``_glossary_cache`` と同じ insertion-stable
# sort を使う。
_sorted_glossary_regexes_cache: list[_GlossaryTerm] | None = None


def _clear_caches() -> None:
    """モジュールレベル cache を消去 (underlying data を差し替える test 用)。

    single-underscore な private 関数として export する (dunder にすると Python の
    名前マングリング対象にならないものの、``from ... import __clear_caches`` は
    syntactically 許可されていても読みにくいため)。
    """
    global _glossary_cache, _patterns_cache, _sorted_glossary_regexes_cache
    _glossary_cache = None
    _patterns_cache = None
    _sorted_glossary_regexes_cache = None


def load_glossary(path: Path | str = GLOSSARY_PATH) -> list[str]:
    """``docs/GLOSSARY.md`` をパースし、挿入順を保った canonical 用語リストを返す。

    各 ``##`` 見出し配下の ``| 用語 | ... |`` 行から先頭セルを抽出する。backtick
    包みの code cell と header separator 行は無視。初回成功時のみ cache する。

    **戻り値は set ではなく list**: JS `Set` の挿入順セマンティクスを踏襲し、
    ``mask_segment_text`` の長さ降順 stable sort で同長タイの順序が mjs と
    byte 一致するようにする (codex Round 4 指摘)。重複は登場順で破棄する。
    """
    global _glossary_cache
    if _glossary_cache is not None:
        return _glossary_cache

    md = Path(path).read_text(encoding="utf-8")
    terms: list[str] = []
    seen: set[str] = set()
    in_table = False
    skip_separator = False

    for line in md.split("\n"):
        if line.startswith("## "):
            in_table = False
            continue
        if line.startswith("|") and "|" in line:
            if not in_table:
                in_table = True
                skip_separator = True
                continue
            if skip_separator:
                skip_separator = False
                continue
            cells = [c.strip() for c in line.split("|")]
            raw = cells[1] if len(cells) > 1 else ""
            if not raw:
                continue
            term = raw.strip("`").strip()
            if term and term not in seen:
                terms.append(term)
                seen.add(term)
        else:
            in_table = False

    _glossary_cache = terms
    return terms


def _translate_js_flags_to_python(flags: str) -> int:
    """JS regex flag 文字列を Python ``re`` フラグへマップする。

    mjs loader は ``matchAll`` のため ``g`` を必須化するが、Python ``finditer`` は
    global 動作がデフォルトなので ``g`` は無視してよい。

    **Phase 3 M4 288-page conformance で発覚した bug 修正**:
    JS default の ``\\b`` は **ASCII 境界** で、``/pattern/u`` (``u`` フラグ) で
    Unicode 境界になる。一方 Python ``re`` はデフォルト Unicode 境界で、
    ``re.ASCII`` で ASCII 境界になる。この semantic を合わせるため:

    - JS ``u`` フラグ **あり** → Python ``re.UNICODE`` (default 相当) に mapping
    - JS ``u`` フラグ **なし** → Python ``re.ASCII`` を明示的に付ける

    こうしないと ``\\b(?:token|...)\\b`` が CJK 文字 ("tokenを") の直後で mjs
    は境界 match するが Python は ``\\w\\w`` 扱いで match しない、という
    divergence が起きる (sealights-integration 実例)。
    """
    py_flags = 0
    if "i" in flags:
        py_flags |= re.IGNORECASE
    if "m" in flags:
        py_flags |= re.MULTILINE
    if "s" in flags:
        py_flags |= re.DOTALL
    if "u" in flags:
        py_flags |= re.UNICODE
    else:
        # JS default = ASCII 境界。Python default = Unicode 境界。両者を揃える。
        py_flags |= re.ASCII
    return py_flags


def load_invariant_patterns(
    path: Path | str = INVARIANT_PATH,
) -> list[dict[str, Any]]:
    """``docs/INVARIANT_TOKENS.md`` を ``[{id, regex, flags}]`` のリストに分解する。

    各 ``## <id>`` 配下に ``id`` / ``regex`` 行 (オプションで ``flags``) のテーブル
    が続く前提。不正な regex 行は silently skip する (test が拾う mjs 契約)。
    """
    global _patterns_cache
    if _patterns_cache is not None:
        return _patterns_cache

    md = Path(path).read_text(encoding="utf-8")
    patterns: list[dict[str, Any]] = []
    # 最初の ``## `` 見出しより前を捨ててから後続を分割する
    sections = re.split(r"^## ", md, flags=re.MULTILINE)[1:]

    for section in sections:
        first_line = section.split("\n")[0].strip()
        if not first_line or first_line == "登録手順":
            continue
        pattern_id = first_line
        regex_match = re.search(r"\|\s*regex\s*\|\s*`(.+?)`\s*\|", section)
        if not regex_match:
            continue
        flags_match = re.search(r"\|\s*flags\s*\|\s*`(.+?)`\s*\|", section)
        base_flags = flags_match.group(1) if flags_match else ""
        # mjs は matchAll のため ``g`` を強制する。conformance 用に記録だけ残し、
        # Python re 側には流さない。
        flags_str = base_flags if "g" in base_flags else base_flags + "g"
        py_flags = _translate_js_flags_to_python(flags_str)
        try:
            compiled = re.compile(regex_match.group(1), py_flags)
        except re.error:
            continue
        patterns.append({"id": pattern_id, "regex": compiled, "flags": flags_str})

    _patterns_cache = patterns
    return patterns


_PLACEHOLDERS = {"glossary": "__GLOSSARY__", "invariant-pattern": "__INVARIANT__"}


def _get_sorted_glossary_regexes() -> list[_GlossaryTerm]:
    """``mask_segment_text`` 用の sorted ``_GlossaryTerm`` リスト (cache 付き)。

    insertion-stable に長さ降順で並べる
    (``sorted(..., key=len, reverse=True)``)。mask record の順序契約は
    ``glossary`` list の挿入順 → stable 長さ降順 sort により mjs と byte 一致
    する前提で、cache 化しても ``re.compile`` の flag / pattern は一切変えない
    ため observable 出力は不変。initial call の 1 回だけ 2788 term を compile
    し、以降は同一 pattern object を使い回す。``_clear_caches()`` で reset
    される (test で underlying ``docs/GLOSSARY.md`` を差し替えるケース用)。
    """
    global _sorted_glossary_regexes_cache
    if _sorted_glossary_regexes_cache is not None:
        return _sorted_glossary_regexes_cache

    glossary = load_glossary()
    sorted_terms = sorted(glossary, key=len, reverse=True)
    compiled: list[_GlossaryTerm] = []
    for term in sorted_terms:
        escaped = re.escape(term)
        # ``re.ASCII`` は ``\b`` を ASCII 境界として評価させる (JS の ``\b`` と
        # 同一セマンティクス)。Python default の Unicode 境界では CJK 文字が
        # ``\w`` 扱いになるため、``"Testimの設定"`` のように英語 term が JA 文字
        # と接する境界で ``\b`` が発火せず、mjs と結果が divergence する。
        flags = re.IGNORECASE | re.ASCII
        head = r"\b" if re.match(r"\w", term, re.ASCII) else ""
        tail = r"\b" if re.search(r"\w\Z", term, re.ASCII) else ""
        compiled.append(
            _GlossaryTerm(
                term=term,
                folded=term.casefold(),
                pattern=re.compile(rf"\b{escaped}\b", flags),
                edge_pattern=None if head and tail else re.compile(f"{head}{escaped}{tail}", flags),
            )
        )
    _sorted_glossary_regexes_cache = compiled
    return compiled


def _blank(match: re.Match[str]) -> str:
    return "_" * len(match.group(0))


def _span(match: re.Match[str]) -> dict[str, int]:
    return {"start": match.start(), "end": match.end()}


def _is_inside(span: dict[str, int], masks: list[dict[str, Any]]) -> bool:
    return any(
        m["span"]["start"] <= span["start"] and span["end"] <= m["span"]["end"] for m in masks
    )


def _replace_masked_spans(text: str, masks: list[dict[str, Any]]) -> str:
    """``masks`` の範囲を placeholder に置き換える。重なる範囲は 1 つにまとめる。"""
    parts: list[str] = []
    end = 0
    for mask in sorted(masks, key=lambda m: (m["span"]["start"], -m["span"]["end"])):
        start = mask["span"]["start"]
        if start >= end:
            parts += [text[end:start], _PLACEHOLDERS[mask["source"]]]
        end = max(end, mask["span"]["end"])
    return "".join(parts) + text[end:]


def _find_masks(text: str) -> list[tuple[dict[str, Any], bool]]:
    """用語と invariant pattern の一致を、元の文での ``span`` を付けて返す。

    長い用語から順に隠しながら探し、残りに invariant pattern を適用する。記号や日本語で
    始まるか終わる用語は、元の文からも探す。先に隠すと、隣や重なりにある用語と
    invariant pattern が一致しなくなるので、隠さない。

    2 つ目の値は、元の文から探して見つけた一致なら ``True``。
    """
    patterns = load_invariant_patterns()
    found: list[tuple[dict[str, Any], bool]] = []

    # 一致した部分を同じ長さの ``_`` で埋めるので、位置は元の文と変わらない。
    rest = text
    # ``_`` で埋めた部分の中には ``\b`` の境界がなく、``_`` だけの用語もないので、
    # 新しい一致は生まれない。用語を含むかどうかは元の文だけで判定できる。
    folded = text.casefold()
    # ``_get_sorted_glossary_regexes()`` は sort + compile を session 1 回に
    # amortize する cache。同順序・同 flag の組が返るため観測出力は変わらない
    # (PR #386 round 3 の python-fast 高速化)。
    for term, folded_term, pattern, edge_pattern in _get_sorted_glossary_regexes():
        if folded_term not in folded:
            continue
        for match in pattern.finditer(rest):
            found.append(({"source": "glossary", "entry": term, "span": _span(match)}, False))
        rest = pattern.sub(_blank, rest)
        if edge_pattern is None:
            continue
        for match in edge_pattern.finditer(text):
            if not _is_inside(_span(match), [mask for mask, _ in found]):
                found.append(({"source": "glossary", "entry": term, "span": _span(match)}, True))

    for entry in patterns:
        regex: re.Pattern[str] = entry["regex"]
        for match in regex.finditer(rest):
            if len(match.group(0)) == 0:
                continue
            mask = {"source": "invariant-pattern", "pattern": entry["id"], "span": _span(match)}
            found.append((mask, False))
        rest = regex.sub(_blank, rest)

    return found


def mask_segment_text(text: str) -> dict[str, Any]:
    """glossary 用語 + invariant pattern をマスクし、マスク済みテキストと記録を返す。

    各マッチは ``source``、``entry`` / ``pattern``、元の文での ``span`` を coverage
    集計用に記録する。
    """
    if not isinstance(text, str) or len(text) == 0:
        return {"maskedText": text, "masks": []}

    found = _find_masks(text)
    edge_masks = [mask for mask, is_edge in found if is_edge]
    masks = [m for m, is_edge in found if is_edge or not _is_inside(m["span"], edge_masks)]
    return {"maskedText": _replace_masked_spans(text, masks), "masks": masks}


def find_registered_spans(text: str) -> list[tuple[int, int]]:
    """用語と invariant pattern が一致した範囲を、重なるものも含めてすべて返す。

    ``mask_segment_text`` は長い用語から順に隠すので、隠した部分に重なる用語や
    invariant pattern を返さない。登録の有無だけを調べるときは、こちらを使う。
    """
    folded = text.casefold()
    regexes = [
        term.edge_pattern or term.pattern
        for term in _get_sorted_glossary_regexes()
        if term.folded in folded
    ]
    regexes += [entry["regex"] for entry in load_invariant_patterns()]
    return [match.span() for regex in regexes for match in regex.finditer(text)]


_RESIDUE_MIN_WORDS = 3
_RESIDUE_MIN_LENGTH = 15
# ``parity_glossary_mask.mjs:155`` と **意図的に同一** の狭い CJK レンジ。
# ``source_parity_align_scoring.mjs`` は ``\uF900-\uFAFF`` (CJK 互換) と
# ``\u4E00-\u9FFF`` (統合漢字の拡張) を含む広い range を使っており、Python 側
# ``align_scoring.CJK_RE`` はそちらに倣う。両モジュールで range が異なるのは
# mjs から継承した契約で、**統一してはいけない** (port divergence を作る)。
# 将来 mjs 側が統一されたタイミングで Python 側も同時に追従する。
_CJK_CHAR_RE = re.compile(r"[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf\uff00-\uffef]")
_WORD_ASCII_RE = re.compile(r"[a-z]", re.IGNORECASE)

# inline code / link / URL を glossary マスク **前** に剥がす。URL 内に埋め込まれた
# glossary 用語 (``https``, ``ios`` 等) が URL 正規表現より先に消費され、英文片
# (``byby.dev``, ``open.spotify.com`` 等) が residue に残ってしまうバグを防ぐ。
_PRE_STRIP_PATTERNS: tuple[re.Pattern[str], ...] = (
    # GFM double-backtick + single-backtick inline code
    re.compile(r"``(?:[^`]|`(?!`))*``|`[^`]*`"),
    re.compile(r"\[[^\]]*\]\([^)]*\)"),  # markdown link [label](url)
    re.compile(r"<https?://[^>]+>"),  # GFM autolink
    re.compile(r"https?://\S+"),  # bare URL
    re.compile(r"/docs/\S+"),  # internal /docs link
)


def classify_segment(text: str) -> dict[str, Any]:
    """マスク後テキストを「完全カバー」または「未翻訳英文を含む」と分類する。

    順序契約: inline code / markdown link / autolink / bare URL / ``/docs`` link を
    glossary + invariant マスクより **前** に剥がす。そうしないと URL 内に紛れた
    glossary 用語が先に消費されて URL 正規表現が空振りし、英文片が残る。
    """
    if not isinstance(text, str) or len(text) == 0:
        return {"isFullyMasked": True, "residue": ""}

    stripped = text.strip()
    if not re.search(r"[a-zA-Z]", stripped):
        return {"isFullyMasked": True, "residue": ""}

    pre_stripped = text
    for pattern in _PRE_STRIP_PATTERNS:
        pre_stripped = pattern.sub(" ", pre_stripped)

    found = _find_masks(pre_stripped)
    chars = list(_CJK_CHAR_RE.sub(" ", pre_stripped))
    # 記号や日本語の端は、``{name}.apk`` のように語の途中にも現れる。空白を残して文字だけを
    # 消し、語の区切りを増やしも減らしもしない。
    for mask, is_edge in found:
        start, end = mask["span"]["start"], mask["span"]["end"]
        if is_edge:
            chars[start:end] = [c if c.isspace() else "" for c in chars[start:end]]
        else:
            chars[start:end] = [" "] + [""] * (end - start - 1)
    english_portion = "".join(chars).strip()

    if len(english_portion) < _RESIDUE_MIN_LENGTH:
        return {"isFullyMasked": True, "residue": ""}
    words = [w for w in re.split(r"\s+", english_portion) if _WORD_ASCII_RE.search(w)]
    if len(words) < _RESIDUE_MIN_WORDS:
        return {"isFullyMasked": True, "residue": ""}

    return {"isFullyMasked": False, "residue": english_portion}


@dataclass
class MaskCoverage:
    """run 単位で使うマスク coverage の stateful 集計器。

    ``record(...)`` で segment ごとの mask を追加し、``to_json()`` で
    ``parity-check-status.json`` の ``debug.maskCoverage`` に出力する dict を
    返す (mjs の closure bag と対応する型付き object)。

    旧実装は dict callback (``{"record": fn, "toJSON": fn}``) を返していたが、
    duck-typed API では mypy / IDE 補完が効かず、snake_case kwarg 契約の drift を
    早期検知できなかった (PR #384 round 1 の kwarg name bug が該当)。型付き
    class 化することで callback 呼び出し側 (check_source_parity.py) の静的検査を
    通す。``to_json()`` の出力 shape は旧 ``toJSON`` と byte-identical で、
    ``debug.maskCoverage`` の JSON 契約は不変。
    """

    _entries: list[dict[str, Any]] = field(default_factory=list)
    _by_glossary: dict[str, int] = field(default_factory=dict)
    _by_pattern: dict[str, int] = field(default_factory=dict)

    def record(
        self,
        *,
        slug: str,
        segment_kind: str,
        section_path: str,
        masks: list[dict[str, Any]],
    ) -> None:
        """1 segment 分の mask 記録を追加する。

        ``masks`` が空 / 非 list の場合は早期 return する (mjs 旧実装と同じ)。
        kwargs は **snake_case** が契約: ``segment_kind`` / ``section_path``。
        camelCase 渡しは ``TypeError`` になる (regression guard として意図的)。
        """
        if not isinstance(masks, list) or not masks:
            return
        self._entries.append(
            {
                "slug": slug,
                "segmentKind": segment_kind,
                "sectionPath": section_path,
                "masks": masks,
            }
        )
        for mask in masks:
            if mask.get("source") == "glossary":
                self._by_glossary[mask["entry"]] = self._by_glossary.get(mask["entry"], 0) + 1
            elif mask.get("source") == "invariant-pattern":
                self._by_pattern[mask["pattern"]] = self._by_pattern.get(mask["pattern"], 0) + 1

    def to_json(self) -> dict[str, Any]:
        """``debug.maskCoverage`` 用の JSON-serializable dict を返す。

        出力 shape は旧 closure bag の ``toJSON()`` と byte-identical (外部
        consumer である parity-check-status.json の contract を保つ)。
        """
        return {
            "maskedSegments": list(self._entries),
            "summary": {
                "segmentsMasked": len(self._entries),
                "byGlossaryEntry": dict(self._by_glossary),
                "byInvariantPattern": dict(self._by_pattern),
            },
        }


def create_mask_coverage() -> MaskCoverage:
    """新しい ``MaskCoverage`` instance を返す factory。

    関数名は旧 dict-returning API との互換性のため維持する (call site が
    ``create_mask_coverage()`` を呼ぶ点は不変)。
    """
    return MaskCoverage()


__all__ = [
    "GLOSSARY_PATH",
    "INVARIANT_PATH",
    "MaskCoverage",
    "_clear_caches",
    "load_glossary",
    "load_invariant_patterns",
    "mask_segment_text",
    "classify_segment",
    "create_mask_coverage",
]
