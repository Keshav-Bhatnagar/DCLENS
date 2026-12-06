import re
from dataclasses import dataclass
from typing import List, Optional, Tuple


@dataclass
class TextChunk:
    id: str
    content: str
    metadata: dict
    start_char: int
    end_char: int
    chunk_index: int


_MD_HEADING_RE = re.compile(r"^#{1,6}\s+(.+)$")
_NUMBERED_HEADING_RE = re.compile(
    r"^(?:(?:section|clause|article|phase|part)\s+\d+(?:\.\d+)*[:.\-\s]+|\d+(?:\.\d+)*\.\s+[A-Z])(.+)$",
    re.IGNORECASE,
)
_ALL_CAPS_HEADING_RE = re.compile(r"^[A-Z][A-Z0-9\s&/\-]{3,70}:?$")


def _detect_heading(block: str) -> Optional[str]:
    """Return normalized heading title if a single-line block looks like a section header."""
    lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
    if len(lines) != 1:
        return None
    line = lines[0]
    if len(line) > 100 or line.endswith("."):
        return None
    m = _MD_HEADING_RE.match(line)
    if m:
        return m.group(1).strip().rstrip(":")
    if _ALL_CAPS_HEADING_RE.match(line) and any(c.isalpha() for c in line):
        return line.rstrip(":").strip()
    if len(line) <= 75 and _NUMBERED_HEADING_RE.match(line) and not any(ch in line for ch in ";?!"):
        return line.rstrip(":").strip()
    return None


def _is_markdown_table(block: str) -> bool:
    """Detect pipe-delimited Markdown or TSV/CSV-like tabular blocks."""
    lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
    if len(lines) < 2:
        return False
    pipe_lines = sum(1 for ln in lines if ln.count("|") >= 2)
    return pipe_lines >= max(2, len(lines) // 2)


def _split_table_preserving_header(block: str, max_size: int) -> List[str]:
    """Split a large Markdown table along row boundaries while repeating the header row."""
    lines = [ln.rstrip() for ln in block.splitlines() if ln.strip()]
    if len(lines) <= 2 or len(block) <= max_size:
        return [block]

    # Identify header + separator (e.g. | Col A | Col B | / |---|---|)
    header_lines = [lines[0]]
    body_start = 1
    if len(lines) > 1 and re.match(r"^\|?[\s:\-|]+\|?$", lines[1]):
        header_lines.append(lines[1])
        body_start = 2

    header_prefix = "\n".join(header_lines)
    out: List[str] = []
    buf_lines = list(header_lines)

    for row in lines[body_start:]:
        candidate = "\n".join(buf_lines + [row])
        if len(candidate) > max_size and len(buf_lines) > len(header_lines):
            out.append("\n".join(buf_lines))
            buf_lines = list(header_lines) + [row]
        else:
            buf_lines.append(row)

    if len(buf_lines) > len(header_lines) or not out:
        out.append("\n".join(buf_lines))
    return out


class TextChunker:
    """
    Heading-aware, table-safe semantic text chunker.
    Splits documents into overlapping chunks while preserving:
    - Active section/Markdown headings (stored in metadata["section_heading"] and
      injected as a concise context prefix on continuation chunks).
    - Markdown table row integrity (never splits mid-row; repeats table header).
    - Natural paragraph and sentence boundaries.
    """

    def __init__(
        self,
        chunk_size: int = 500,
        chunk_overlap: int = 100,
        min_chunk_size: int = 80,
    ):
        self.chunk_size = chunk_size
        self.chunk_overlap = chunk_overlap
        self.min_chunk_size = min_chunk_size

    def _decorate_with_heading(self, content: str, heading: Optional[str]) -> str:
        body = content.strip()
        if not heading:
            return body
        # Avoid duplicating heading if it is already present at the start of the chunk
        head_lower = heading.lower()
        first_line = body.splitlines()[0].lower() if body else ""
        if head_lower in first_line or f"[section: {head_lower}]" in body.lower():
            return body
        return f"[Section: {heading}]\n{body}"

    def split_text(
        self,
        text: str,
        document_id: str = "doc",
        base_metadata: Optional[dict] = None,
    ) -> List[TextChunk]:
        if not text or not text.strip():
            return []

        clean_text = text.strip()
        metadata = dict(base_metadata or {})
        metadata.setdefault("document_id", document_id)

        raw_blocks = re.split(r"\n\s*\n", clean_text)
        chunks: List[TextChunk] = []

        current_buffer = ""
        current_start = 0
        chunk_idx = 0
        active_heading: Optional[str] = None
        buffer_heading: Optional[str] = None
        buffer_has_table = False

        def _flush(force: bool = False) -> None:
            nonlocal current_buffer, current_start, chunk_idx, buffer_heading, buffer_has_table
            stripped = current_buffer.strip()
            min_len = 20 if force else self.min_chunk_size
            if not stripped or len(stripped) < min_len:
                return
            end_char = current_start + len(current_buffer)
            decorated = self._decorate_with_heading(stripped, buffer_heading)
            chunk_meta = {**metadata, "chunk_index": chunk_idx}
            if buffer_heading:
                chunk_meta["section_heading"] = buffer_heading
            if buffer_has_table:
                chunk_meta["has_table"] = True
            chunks.append(
                TextChunk(
                    id=f"{document_id}_chunk_{chunk_idx}",
                    content=decorated,
                    metadata=chunk_meta,
                    start_char=current_start,
                    end_char=end_char,
                    chunk_index=chunk_idx,
                )
            )
            chunk_idx += 1
            current_buffer = ""
            buffer_has_table = False
            buffer_heading = active_heading

        # Pre-expand blocks so leading heading lines inside a paragraph get peeled off cleanly
        blocks: List[Tuple[str, bool]] = []  # (block_text, is_table)
        for raw in raw_blocks:
            block = raw.strip()
            if not block:
                continue
            lines = block.splitlines()
            if len(lines) > 1 and _detect_heading(lines[0]):
                blocks.append((lines[0].strip(), False))
                rest = "\n".join(lines[1:]).strip()
                if rest:
                    blocks.append((rest, _is_markdown_table(rest)))
            else:
                blocks.append((block, _is_markdown_table(block)))

        for block, is_table in blocks:
            detected = None if is_table else _detect_heading(block)
            if detected:
                # Section boundary: flush buffered text from previous section if substantial
                if len(current_buffer.strip()) >= self.min_chunk_size:
                    _flush(force=False)
                active_heading = detected
                if not current_buffer.strip():
                    buffer_heading = active_heading
                # Include heading line in buffer if room, otherwise let metadata/decorator carry it
                if not current_buffer:
                    current_buffer = block
                else:
                    current_buffer = f"{current_buffer}\n\n{block}"
                continue

            if not buffer_heading and active_heading:
                buffer_heading = active_heading

            if is_table:
                table_parts = _split_table_preserving_header(block, self.chunk_size)
                for part in table_parts:
                    if current_buffer and len(current_buffer) + len(part) + 2 > self.chunk_size:
                        if len(current_buffer.strip()) >= self.min_chunk_size:
                            _flush(force=False)
                    buffer_has_table = True
                    buffer_heading = buffer_heading or active_heading
                    current_buffer = f"{current_buffer}\n\n{part}".strip() if current_buffer else part
                    if len(current_buffer) >= self.chunk_size:
                        _flush(force=False)
                continue

            # Regular prose paragraph
            if len(block) > self.chunk_size:
                sentences = re.split(r"(?<=[.!?])\s+", block)
                for sentence in sentences:
                    sentence = sentence.strip()
                    if not sentence:
                        continue

                    if len(current_buffer) + len(sentence) + 1 > self.chunk_size:
                        if len(current_buffer) >= self.min_chunk_size:
                            prev_buf = current_buffer
                            end_char = current_start + len(prev_buf)
                            _flush(force=False)
                            overlap_len = min(len(prev_buf), self.chunk_overlap)
                            current_buffer = (prev_buf[-overlap_len:] + " " + sentence).strip()
                            current_start = max(0, end_char - overlap_len)
                            buffer_heading = active_heading
                        else:
                            current_buffer = f"{current_buffer} {sentence}".strip()
                    else:
                        current_buffer = (
                            f"{current_buffer} {sentence}".strip()
                            if current_buffer
                            else sentence
                        )
            else:
                if len(current_buffer) + len(block) + 2 > self.chunk_size:
                    if len(current_buffer) >= self.min_chunk_size:
                        prev_buf = current_buffer
                        end_char = current_start + len(prev_buf)
                        _flush(force=False)
                        overlap_len = min(len(prev_buf), self.chunk_overlap)
                        current_buffer = (prev_buf[-overlap_len:] + "\n\n" + block).strip()
                        current_start = max(0, end_char - overlap_len)
                        buffer_heading = active_heading
                    else:
                        current_buffer = f"{current_buffer}\n\n{block}".strip()
                else:
                    current_buffer = (
                        f"{current_buffer}\n\n{block}".strip()
                        if current_buffer
                        else block
                    )

        # Flush remaining buffer
        _flush(force=True)
        return chunks
