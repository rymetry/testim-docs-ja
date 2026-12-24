from __future__ import annotations

import html
import re
from collections import Counter
from decimal import Decimal

__all__ = ["code_words", "number_counts"]

_LIST_NUMBER = re.compile(r"^\d+\.\s")
_ASCII_URL = re.compile(r"https?://[!-~]+")
_THIRD_PARTY = re.compile(r"3rd party")
_GROUPED_DIGITS = re.compile(r"(?<![\d,])\d{1,3}(?:,\d{3})+(?!,?\d)")
_SCALES = {"million": 1_000_000, "万": 10_000}
_NUMBER = re.compile(rf"(\d+(?:\.\d+)?)\s*({'|'.join(_SCALES)})|\d+(?:\.\d+)*")

# 英語原文では、行末の ``\`` がこの文字列に化けている。
_EN_LINE_CONTINUATION = "§§§LINEBREAK§§§"
_XPATH_OR_NETWORK_PATH = r"\*|[A-Za-z0-9_.-]+[/\[]"
_LINE_COMMENT = re.compile(rf"(?<!\S)//(?!{_XPATH_OR_NETWORK_PATH}).*")
_TRAILING_COMMA = re.compile(r",(?=\s*[\])}])")
_CODE_WORD = re.compile(r"""[\w@$%.-]+|[^\s"'“”;()]""")


def _number(found: re.Match[str]) -> str:
    digits, scale = found.groups()
    return f"{(Decimal(digits) * _SCALES[scale]).normalize():f}" if scale else found[0]


def number_counts(text: str) -> Counter[str]:
    """segment の ``textNorm`` に現れる数値と回数。行頭の ``N.`` はリスト番号なので含めない。"""
    text = _LIST_NUMBER.sub("", html.unescape(text))
    text = _THIRD_PARTY.sub("", _ASCII_URL.sub("", text))
    text = _GROUPED_DIGITS.sub(lambda m: m[0].replace(",", ""), text)
    return Counter(map(_number, _NUMBER.finditer(text)))


def code_words(code: str) -> list[str]:
    """コードブロックの語と記号を出現順に返す。

    引用符、``;``、丸括弧、閉じ括弧の前の ``,``、空白の量、``//`` コメントの違いは残らない。
    """
    code = _LINE_COMMENT.sub("", code.replace(_EN_LINE_CONTINUATION, "\\"))
    return _CODE_WORD.findall(_TRAILING_COMMA.sub("", code))
