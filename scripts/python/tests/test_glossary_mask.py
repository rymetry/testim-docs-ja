"""glossary_mask のユニットテスト — 用語集 / invariant pattern マスキング。"""

from __future__ import annotations

import pytest

from testim_parity.glossary_mask import (
    classify_segment,
    create_mask_coverage,
    find_registered_spans,
    load_glossary,
    load_invariant_patterns,
    mask_segment_text,
)


def test_load_glossary_returns_ordered_list():
    """挿入順を保った list を返す (JS `Set` の iteration order 互換)。"""
    terms = load_glossary()
    assert isinstance(terms, list)
    assert len(terms) > 0
    # 重複なしを確認 (挿入時に dedup している契約)
    assert len(terms) == len(set(terms))


def test_load_invariant_patterns_returns_compiled_regexes():
    patterns = load_invariant_patterns()
    assert isinstance(patterns, list)
    assert len(patterns) > 0
    first = patterns[0]
    assert "id" in first
    assert "regex" in first


class TestMaskSegmentText:
    def test_empty_returns_empty(self):
        out = mask_segment_text("")
        assert out["masks"] == []

    def test_non_string_returns_input(self):
        out = mask_segment_text(None)  # type: ignore[arg-type]
        assert out["masks"] == []

    def test_masks_glossary_term(self):
        # "Testim" は glossary に含まれているため placeholder に置き換えられる
        out = mask_segment_text("This is Testim.")
        assert "__GLOSSARY__" in out["maskedText"]
        assert any(m["source"] == "glossary" for m in out["masks"])

    def test_masks_glossary_term_adjacent_to_cjk(self):
        """CJK 文字に隣接した英語 term も mask される (``\\b`` ASCII 境界)。

        Python default の ``\\b`` は Unicode 境界で、CJK 文字が ``\\w`` 扱いに
        なるため "Testimの設定" のような JA 隣接テキストで mask が発火しない
        regression があった。``re.ASCII`` flag で mjs と同一セマンティクスに
        固定する (post-merge review H1 指摘)。
        """
        for text in ("Testimの設定", "設定Testimを使う", "TestimとTestOpsを使う"):
            out = mask_segment_text(text)
            glossary_masks = [m for m in out["masks"] if m["source"] == "glossary"]
            assert glossary_masks, f"expected glossary mask for {text!r}, got none"

    @pytest.mark.parametrize(
        ("text", "masked_text", "masks"),
        [
            pytest.param(
                "TESTIMとtestim",
                "__GLOSSARY__と__GLOSSARY__",
                [("Testim", 0, 6), ("Testim", 7, 13)],
                id="another-case",
            ),
            pytest.param(
                "Visual EDITOR",
                "__GLOSSARY__",
                [("Visual Editor", 0, 13)],
                id="mixed-case",
            ),
            pytest.param(
                "pRo機能x",
                "__GLOSSARY__x",
                [("PRO機能", 0, 5)],
                id="term-with-japanese",
            ),
            pytest.param(
                "Teſtim ß TESTIM",
                "Teſtim ß __GLOSSARY__",
                [("Testim", 9, 15)],
                id="spans-count-original-letters",
            ),
            pytest.param(
                "ßTestimſ",
                "ß__GLOSSARY__ſ",
                [("Testim", 1, 7)],
                id="non-ascii-letter-is-a-boundary",
            ),
            pytest.param(
                "Teſtim Visual Editor",
                "Teſtim __GLOSSARY__",
                [("Visual Editor", 7, 20)],
                id="lookalike-does-not-hide-another-term",
            ),
            pytest.param(
                "QuAgGa ß",
                "QuAgGa ß",
                [],
                id="text-without-terms-is-unchanged",
            ),
            pytest.param(
                "iOs TESTIM.IO tEsTiM ApI",
                "__GLOSSARY__ __GLOSSARY__ __GLOSSARY__ __GLOSSARY__",
                [("Testim.io", 4, 13), ("Testim", 14, 20), ("API", 21, 24), ("iOS", 0, 3)],
                id="longest-term-first",
            ),
            pytest.param(
                "testim と github の連携",
                "__GLOSSARY__ と __GLOSSARY__ の連携",
                [("Testim", 0, 6), ("GitHub", 9, 15)],
                id="same-length-in-glossary-order",
            ),
        ],
    )
    def test_masks_every_term_whatever_its_case(self, text, masked_text, masks):
        assert mask_segment_text(text) == {
            "maskedText": masked_text,
            "masks": [
                {"source": "glossary", "entry": entry, "span": {"start": start, "end": end}}
                for entry, start, end in masks
            ],
        }

    def test_equal_length_tie_preserves_insertion_order(self):
        """同長タイが insertion order を保持することを保証する (codex Round 4 指摘)。

        ``iOS`` と ``ios`` は両方 3 文字だが glossary 上の登場順 (``iOS`` が先)
        に合わせて mask entry も ``iOS`` 先行で emit される。Python `set` を
        使っていた Round 3 以前は hash randomization で順序が swap し得た。
        """
        out = mask_segment_text("Use iOS in https://open.spotify.com on iOS")
        glossary_masks = [m for m in out["masks"] if m["source"] == "glossary"]
        # "iOS" マッチが存在し、entry は "iOS" (大文字) であることを確認。
        # mjs は glossary の登場順で sort stable なので、同じ "iOS" が emit される。
        ios_masks = [m for m in glossary_masks if m["entry"].lower() == "ios"]
        assert ios_masks, "iOS mask should be emitted"
        # 登場順 (挿入順) に従って "iOS" (大文字) を優先する
        assert all(m["entry"] == "iOS" for m in ios_masks), (
            f"tie-break order regressed: got {[m['entry'] for m in ios_masks]!r}"
        )

    @pytest.mark.parametrize(
        ("text", "masked_text", "entry"),
        [
            pytest.param("/help を実行", "__GLOSSARY__ を実行", "/help", id="symbol-first"),
            pytest.param(
                "値は Body (JSON) です", "値は __GLOSSARY__ です", "Body (JSON)", id="symbol-last"
            ),
            pytest.param(
                "値はBody (JSON)です",
                "値は__GLOSSARY__です",
                "Body (JSON)",
                id="between-japanese",
            ),
            pytest.param(
                "Run config.を開く", "__GLOSSARY__を開く", "Run config.", id="symbol-then-japanese"
            ),
            pytest.param("PRO機能 を使う", "__GLOSSARY__ を使う", "PRO機能", id="japanese-last"),
            pytest.param(
                "設定は Run config.", "設定は __GLOSSARY__", "Run config.", id="end-of-text"
            ),
            pytest.param(
                "このテスト構成を開く",
                "この__GLOSSARY__を開く",
                "テスト構成",
                id="japanese-first-and-last",
            ),
            pytest.param(
                "**Where Can You Improve?**",
                "**__GLOSSARY__**",
                "Where Can You Improve?",
                id="symbol-next-to-symbol",
            ),
            pytest.param("foo/help", "foo__GLOSSARY__", "/help", id="letter-before-symbol"),
            pytest.param("Run config.x", "__GLOSSARY__x", "Run config.", id="letter-after-symbol"),
            pytest.param("xテスト構成2", "x__GLOSSARY__2", "テスト構成", id="between-ascii"),
            pytest.param(
                "Filter (Where) を開く",
                "__GLOSSARY__ を開く",
                "Filter (Where)",
                id="before-invariant",
            ),
        ],
    )
    def test_masks_term_with_symbol_or_japanese_at_its_end(self, text, masked_text, entry):
        out = mask_segment_text(text)
        assert out["maskedText"] == masked_text
        assert [m.get("entry") for m in out["masks"]] == [entry]

    def test_masks_adjacent_terms(self):
        out = mask_segment_text("/help Testim/help")
        assert out["maskedText"] == "__GLOSSARY__ __GLOSSARY____GLOSSARY__"
        assert [m.get("entry") for m in out["masks"]] == ["Testim", "/help", "/help"]

    def test_masks_overlapping_terms(self):
        out = mask_segment_text("Execute Driver Script Step (Mobile) を使う")
        assert out["maskedText"] == "__GLOSSARY__ を使う"

    @pytest.mark.parametrize(
        ("text", "entries"),
        [
            pytest.param("foo/help API", ["/help", "API"], id="longest-first"),
            pytest.param("API と /help", ["/help", "API"], id="longest-first-in-original-text"),
            pytest.param("Build .ipa", ["Build .ipa"], id="inside-a-longer-term"),
        ],
    )
    def test_records_terms_longest_first_and_once(self, text, entries):
        assert [m.get("entry") for m in mask_segment_text(text)["masks"]] == entries

    def test_masks_cli_flag_next_to_term(self):
        out = mask_segment_text("--headless-mode/help")
        assert out["maskedText"] == "__INVARIANT__"

    def test_records_overlapping_patterns_once(self):
        out = mask_segment_text("--list-mobile-apps を指定")
        assert [m.get("pattern") for m in out["masks"]] == ["cli-flag"]

    def test_masks_file_name_that_starts_with_term(self):
        out = mask_segment_text("GitHub.yml を編集")
        assert out["maskedText"] == "__INVARIANT__ を編集"

    @pytest.mark.parametrize(
        "text",
        [
            "/helpful",
            "/help2",
            "/help_",
            ".apks",
            "aRun config.",
            "3Run config.",
            "_Run config.",
            "param12",
        ],
    )
    def test_does_not_mask_part_of_a_longer_word(self, text):
        assert mask_segment_text(text) == {"maskedText": text, "masks": []}


class TestFindRegisteredSpans:
    @pytest.mark.parametrize(
        ("text", "names"),
        [
            pytest.param(
                "Tricentis Testim Copilot", ["Tricentis Testim", "Testim Copilot"], id="overlap"
            ),
            pytest.param("Use /help or Body (JSON)", ["/help", "Body (JSON)"], id="symbol-at-end"),
            pytest.param("Before VISUAL EDITOR", ["VISUAL EDITOR"], id="another-case"),
            pytest.param(
                "The Scroll (to element/on page)",
                ["Scroll", "Scroll (to element/on page)"],
                id="invariant-pattern-over-a-term",
            ),
        ],
    )
    def test_returns_every_registered_name(self, text, names):
        found = [text[start:end] for start, end in find_registered_spans(text)]
        assert set(names) <= set(found)

    def test_returns_each_place_of_a_repeated_name(self):
        assert {(0, 6), (11, 17)} <= set(find_registered_spans("Testim and Testim"))

    @pytest.mark.parametrize("text", ["", "Adding", "Testimonial"])
    def test_returns_nothing_for_unregistered_words(self, text):
        assert find_registered_spans(text) == []


class TestClassifySegment:
    def test_empty_text(self):
        result = classify_segment("")
        assert result["isFullyMasked"] is True

    def test_no_ascii(self):
        result = classify_segment("日本語だけのテキスト")
        assert result["isFullyMasked"] is True

    def test_fully_masked_short_residue(self):
        # 短すぎる residue は fully-masked 判定
        result = classify_segment("Testim")
        assert result["isFullyMasked"] is True

    def test_masked_terms_do_not_count_toward_residue_length(self):
        # 用語の跡を空白 1 つと数え、前後の空白を除くと 14 文字になる
        result = classify_segment("Testim ox yak Testim emu g")
        assert result == {"isFullyMasked": True, "residue": ""}

    def test_untranslated_english_prose_detected(self):
        # 十分に長く (>= RESIDUE_MIN_LENGTH=15) かつ、glossary / invariant / URL
        # / code span のいずれにもマッチしないプレーン英文。
        text = "zebra quagga tapir okapi narwhal wombat aardvark pangolin"
        result = classify_segment(text)
        assert result["isFullyMasked"] is False
        assert result["residue"]
        # 明らかに翻訳済み日本語文は isFullyMasked=True になる
        ja_result = classify_segment("これは完全に日本語のみで構成されたテキストです。")
        assert ja_result["isFullyMasked"] is True

    @pytest.mark.parametrize(
        "text",
        [
            "expires (max-age) と run config. を設定します。",
            "Jiraテスト構成、Xrayテスト構成、Oktaテスト構成",
            "テスト構成Ctrl+S、テスト構成Ctrl+P、テスト構成Ctrl+C",
            "Jiraテスト構成/generate、Xrayテスト構成/generate、Oktaテスト構成/generate",
            "Before Step (Mobile) と After Step (Mobile) と Shared Step (Mobile)",
            "config.app.yml、deploy.app.yml、release.app.yml を編集します。",
            "{appname}.apk/{appname}.ipa/{appname}.app のいずれかを指定します。",
            "debug 用の .apk と release 用の .apk を用意します。",
        ],
    )
    def test_terms_with_symbols_or_japanese_are_not_untranslated(self, text):
        assert classify_segment(text) == {"isFullyMasked": True, "residue": ""}

    @pytest.mark.parametrize(
        "text",
        [
            "Body (JSON)-encoded requests only",
            "approval/Testim/rejection workflow",
            "approval(draft).docx/rejection workflow",
            "One option—Body (JSON)—remains.",
            "One option—テスト構成—remains.",
            "One option—.docx—remains.",
            "Navigate to Runs > Configuration List.",
        ],
    )
    def test_untranslated_words_next_to_term_are_reported(self, text):
        assert classify_segment(text)["isFullyMasked"] is False


class TestCoverageAggregator:
    def test_record_and_aggregate(self):
        cov = create_mask_coverage()
        cov.record(
            slug="x",
            segment_kind="paragraph",
            section_path="A",
            masks=[{"source": "glossary", "entry": "Testim", "span": {"start": 0, "end": 6}}],
        )
        snap = cov.to_json()
        assert snap["summary"]["segmentsMasked"] == 1
        assert snap["summary"]["byGlossaryEntry"] == {"Testim": 1}

    def test_skip_on_empty_masks(self):
        cov = create_mask_coverage()
        cov.record(slug="x", segment_kind="paragraph", section_path="A", masks=[])
        assert cov.to_json()["summary"]["segmentsMasked"] == 0

    def test_records_invariant_pattern_counter(self):
        cov = create_mask_coverage()
        cov.record(
            slug="test/slug",
            segment_kind="paragraph",
            section_path="Overview",
            masks=[
                {"source": "glossary", "entry": "Visual Editor", "span": {"start": 0, "end": 13}},
                {
                    "source": "invariant-pattern",
                    "pattern": "cli-flag",
                    "span": {"start": 20, "end": 32},
                },
            ],
        )
        json = cov.to_json()
        assert json["summary"]["segmentsMasked"] == 1
        assert json["summary"]["byGlossaryEntry"] == {"Visual Editor": 1}
        assert json["summary"]["byInvariantPattern"] == {"cli-flag": 1}
        assert len(json["maskedSegments"]) == 1

    def test_mask_coverage_object_is_typed_and_has_methods(self):
        """``create_mask_coverage()`` returns a ``MaskCoverage`` instance exposing
        ``record`` / ``to_json`` as methods (not a dict with callable values).

        Regression guard for the PR A refactor: the old dict-returning API
        (``cov["record"](...)``) silently tolerated camelCase kwargs when mask
        lists were empty, masking kwarg drift bugs (PR #384 round1). The typed
        class makes static analyzers catch that class of failure.
        """
        from testim_parity.glossary_mask import MaskCoverage

        cov = create_mask_coverage()
        assert isinstance(cov, MaskCoverage)
        assert callable(cov.record)
        assert callable(cov.to_json)


# ---------------------------------------------------------------------------
# Phase 5 gap-fill: mjs parity_glossary_mask.test.mjs の edge case 網羅
# ---------------------------------------------------------------------------


class TestGlossaryContract:
    """docs/GLOSSARY.md の canonical 用語 / 一般語除外 contract の regression guard。"""

    def test_canonical_terms_include_testim_and_visual_editor(self) -> None:
        glossary = load_glossary()
        assert "Testim" in glossary
        assert "Visual Editor" in glossary
        assert "Test Editor" in glossary

    def test_no_common_english_words_registered(self) -> None:
        """一般語 (Enter/Tab/Approve/Page Up/Page Down) を registering してはいけない。

        ``\\b`` word-boundary match で他文脈の短い英文を silently mask し、
        RESIDUE_MIN_WORDS=3 を bypass する false-negative を防ぐ。
        """
        glossary = set(load_glossary())
        for forbidden in ("Enter", "Tab", "Approve", "Page Up", "Page Down"):
            assert forbidden not in glossary, (
                f"GLOSSARY must not include generic word {forbidden!r}"
            )

    def test_no_compound_general_words(self) -> None:
        glossary = set(load_glossary())
        for forbidden in ("browser version", "major version", "Add action", "Add validation"):
            assert forbidden not in glossary

    @pytest.mark.parametrize(
        "text",
        ["Click Approve now", "Press Enter key", "Select Tab here"],
    )
    def test_three_word_all_english_segment_is_flagged(self, text: str) -> None:
        """一般語を含む 3 語全英文 segment は mask で bypass しない。"""
        assert classify_segment(text)["isFullyMasked"] is False

    @pytest.mark.parametrize(
        "text",
        [
            "Click Add action button",
            "Please Add validation now",
            "Select browser version carefully",
            "Choose major version now",
        ],
    )
    def test_compound_general_words_regression(self, text: str) -> None:
        assert classify_segment(text)["isFullyMasked"] is False


class TestInvariantPatterns:
    """INVARIANT_TOKENS.md に登録されるべき pattern id の regression guard。"""

    FROZEN_IDS = (
        "inline-js-throw-return",
        "table-header-pattern",
        "sfdc-ui-name-with-parens",
        "keyboard-shortcut-spaced",
        "common-it-loanword-device",
        "common-it-loanword-network",
        "common-it-loanword-ops",
        "technical-concept-repo",
        "technical-concept-auth",
        "technical-concept-validation",
    )

    def test_loaded_patterns_have_id_and_compiled_regex(self) -> None:
        patterns = load_invariant_patterns()
        for p in patterns:
            assert isinstance(p["id"], str)
            assert hasattr(p["regex"], "search")  # compiled re pattern

    def test_returns_superset_of_frozen_canonical_ids(self) -> None:
        ids = {p["id"] for p in load_invariant_patterns()}
        for frozen in self.FROZEN_IDS:
            assert frozen in ids, (
                f"frozen canonical pattern {frozen!r} must remain in INVARIANT_TOKENS.md"
            )

    def test_narrow_split_removed_old_wide_ids(self) -> None:
        """M4 T19 で削除された旧 wide pattern が再登場していないこと。"""
        ids = {p["id"] for p in load_invariant_patterns()}
        for removed in ("common-it-loanword", "technical-concept-term"):
            assert removed not in ids


class TestMaskRestoredPatterns:
    """PR #286-#291 で復元された主要 invariant pattern が動作することを pin する。"""

    def test_cli_flag_masks_project_id(self) -> None:
        result = mask_segment_text("Run with --project-id option.")
        patterns = [m.get("pattern") for m in result["masks"]]
        assert "cli-flag" in patterns

    def test_keyboard_shortcut_masks_ctrl_s(self) -> None:
        result = mask_segment_text("Press Ctrl+S to save.")
        patterns = [m.get("pattern") for m in result["masks"]]
        assert "keyboard-shortcut" in patterns

    def test_keyboard_shortcut_masks_lowercase_modifier(self) -> None:
        """textNorm が lower-case するため、``ctrl+shift+i`` でも match する。"""
        result = mask_segment_text("press ctrl+shift+i to open devtools")
        patterns = [m.get("pattern") for m in result["masks"]]
        assert "keyboard-shortcut" in patterns

    def test_js_exports_expression_masked(self) -> None:
        result = mask_segment_text("add exports.myvar to the scope")
        patterns = [m.get("pattern") for m in result["masks"]]
        assert "js-exports-expression" in patterns

    def test_sfdc_ui_name_with_parens_hit_vs_miss(self) -> None:
        hits = [
            mask_segment_text("Use Count () to check the number of rows."),
            mask_segment_text("Use Filter(Where) to narrow the scope."),
        ]
        miss = mask_segment_text("Please filter the list carefully before submit.")
        for hit in hits:
            assert "sfdc-ui-name-with-parens" in [m.get("pattern") for m in hit["masks"]]
        assert "sfdc-ui-name-with-parens" not in [m.get("pattern") for m in miss["masks"]]

    def test_inline_js_throw_return_hit_vs_miss(self) -> None:
        hit = mask_segment_text("The handler will throw new Error(msg) on failure.")
        miss = mask_segment_text("Review the error message before retry.")
        assert "inline-js-throw-return" in [m.get("pattern") for m in hit["masks"]]
        assert "inline-js-throw-return" not in [m.get("pattern") for m in miss["masks"]]


class TestMaskRecordShape:
    def test_mask_record_has_source_span_start_end(self) -> None:
        result = mask_segment_text("Use the Visual Editor to edit.")
        assert len(result["masks"]) > 0
        for m in result["masks"]:
            assert m["source"] in ("glossary", "invariant-pattern")
            assert isinstance(m["span"], dict)
            assert isinstance(m["span"]["start"], int)
            assert isinstance(m["span"]["end"], int)
            assert m["span"]["end"] > m["span"]["start"]


class TestClassifyUrlStripping:
    """URL-before-mask ordering (PR #293 / §5.3.6 / §5.3.7) の regression guard。"""

    @pytest.mark.parametrize(
        "text",
        [
            "サードパーティアプリは url ベースのスキームのみサポートする場合があります。"
            "例: https://byby.dev/ios-deep-linking 参照。",
            "spotify は次の種類の deep link のみサポートします: "
            "[https://open.spotify.com/artist/abc](https://open.spotify.com/artist/abc)",
            "サードパーティアプリは url ベースのスキームのみサポートする場合があります。"
            "例: <https://byby.dev/ios-deep-linking>",
            "例として `https://byby.dev/ios-deep-linking` を参照してください。",
            "詳細は [Conditions](/docs/editing-tests/conditions) を参照してください。",
            "詳細は https://example.com/docs/%E6%97%A5%E6%9C%AC%E8%AA%9E を参照してください。",
        ],
    )
    def test_urls_in_japanese_context_are_fully_masked(self, text: str) -> None:
        assert classify_segment(text)["isFullyMasked"] is True, text

    @pytest.mark.parametrize(
        "text",
        [
            "This is an untranslated description referring to "
            "https://byby.dev/ios-deep-linking for more details.",
            "The [documentation](https://example.com) describes advanced features in detail.",
            "This page mentions a malformed link https:/example.com that is broken.",
        ],
    )
    def test_untranslated_prose_with_url_is_flagged(self, text: str) -> None:
        assert classify_segment(text)["isFullyMasked"] is False

    def test_double_backtick_content_is_stripped(self) -> None:
        """GFM double-backtick pair の content が residue に残らない (§5.3.6)。"""
        result = classify_segment(
            "``code containing `backticks` here`` のような GFM double-backtick pattern"
        )
        assert result["isFullyMasked"] is True


class TestClassifyCjkHandling:
    """§5.3.7 CJK_RE /g フラグ fix の regression guard。"""

    def test_long_ja_with_embedded_english_prose_flagged(self) -> None:
        text = "これは長い段落です。途中で this is english が混入しています。最後にも日本語。"
        result = classify_segment(text)
        assert result["isFullyMasked"] is False
        # residue には CJK 文字が残らない
        import re

        assert not re.search(r"[\u3040-\u309f\u4e00-\u9faf]", result["residue"])

    def test_pure_english_segment_flagged(self) -> None:
        """CJK 0 文字の純 EN segment は必ず untranslated 扱い。"""
        assert classify_segment("Press Enter key now and confirm")["isFullyMasked"] is False

    def test_mixed_ja_en_genuine_untranslated_prose_flagged(self) -> None:
        text = (
            "設定画面で choose integrate any other application you don't find in the "
            "gallery を選択します。"
        )
        assert classify_segment(text)["isFullyMasked"] is False

    def test_residue_spec_invariant_5(self) -> None:
        """Spec Invariant 5: mixed JA/EN でも residue = バグとして検知。"""
        result = classify_segment("visual editor で click the save button")
        assert result["isFullyMasked"] is False
        assert len(result["residue"]) > 0

    def test_glossary_plus_cjk_with_no_english_residue_is_masked(self) -> None:
        assert classify_segment("test editor を開いて開始します。")["isFullyMasked"] is True
