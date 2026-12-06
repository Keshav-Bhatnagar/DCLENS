import logging
import math
import re
from collections import Counter
from typing import Any, Dict, List, Optional

from app.services.rag.chunking import TextChunk
from app.services.rag.embeddings import EmbeddingEngine, cosine, get_embedding_engine

logger = logging.getLogger("decisionlens.rag.vector_store")

# Weight of exact keyword overlap blended into the semantic score (hybrid retrieval).
# Keeps precise terms like clause numbers, product names and figures from being missed.
LEXICAL_WEIGHT = 0.15

_STOPWORDS = {
    "the", "and", "for", "are", "but", "not", "you", "all", "any", "can", "had", "her", "was", "one",
    "our", "out", "has", "have", "how", "its", "may", "who", "did", "get", "use", "with", "this", "that",
    "from", "they", "will", "what", "when", "where", "which", "while", "about", "would", "there", "their",
    "should", "could", "does", "into", "than", "then", "them", "these", "those", "were", "been", "being",
    "also", "just", "only", "over", "such", "some", "more", "most", "very", "much", "many", "your",
}

_TOKEN_RE = re.compile(r"[a-z0-9₹$€£][a-z0-9\-\.,$%₹€£]*[a-z0-9%]|[a-z0-9]{2,}")


def _keywords(text: str) -> List[str]:
    """
    Extract normalized lexical terms, preserving numeric figures, currency tokens,
    percentages, and clause identifiers alongside standard words.
    """
    tokens = _TOKEN_RE.findall((text or "").lower())
    cleaned: List[str] = []
    for raw in tokens:
        t = raw.strip(".,-")
        if not t or t in _STOPWORDS:
            continue
        # Keep 2-char tokens if they contain digits or domain acronyms (e.g. "99", "ip", "qa", "db", "s3")
        if len(t) >= 3 or any(ch.isdigit() for ch in t) or t in {"ip", "qa", "db", "s3", "ai", "ml", "hr", "dr"}:
            cleaned.append(t)
    return cleaned


def lexical_overlap(query: str, content: str) -> float:
    """Fraction of distinct query keywords that appear in the content (0..1)."""
    q = set(_keywords(query))
    if not q:
        return 0.0
    c = set(_keywords(content))
    return len(q & c) / len(q)


def hybrid_score(semantic: float, query: str, content: str) -> float:
    return (1 - LEXICAL_WEIGHT) * semantic + LEXICAL_WEIGHT * lexical_overlap(query, content)


def bm25_scores(
    query: str,
    contents: List[str],
    k1: float = 1.5,
    b: float = 0.75,
) -> List[float]:
    """
    Compute Okapi BM25 lexical relevance scores across a candidate corpus.
    Excels at exact figures ($18,000, 99.9%, 60 days), clause IDs, vendor names, and acronyms.
    """
    if not contents:
        return []
    q_terms = _keywords(query)
    if not q_terms:
        return [0.0] * len(contents)

    doc_tokens = [_keywords(c) for c in contents]
    doc_lens = [len(toks) for toks in doc_tokens]
    n_docs = len(contents)
    avgdl = (sum(doc_lens) / n_docs) if n_docs else 1.0
    avgdl = max(avgdl, 1.0)

    df: Counter = Counter()
    for toks in doc_tokens:
        for term in set(toks):
            df[term] += 1

    # Deduplicate query terms while weighting rare/numeric terms slightly higher
    unique_q = list(dict.fromkeys(q_terms))
    scores: List[float] = []
    for toks, dl in zip(doc_tokens, doc_lens):
        if not toks:
            scores.append(0.0)
            continue
        tf = Counter(toks)
        s = 0.0
        for term in unique_q:
            freq = tf.get(term, 0)
            if freq == 0:
                continue
            doc_freq = df.get(term, 0)
            # BM25+ smoothed IDF so single-doc or small-collection queries still score cleanly
            idf = math.log(1.0 + (n_docs - doc_freq + 0.5) / (doc_freq + 0.5))
            denom = freq + k1 * (1.0 - b + b * (dl / avgdl))
            term_weight = 1.25 if any(ch.isdigit() for ch in term) else 1.0
            s += term_weight * idf * ((freq * (k1 + 1.0)) / max(denom, 1e-6))
        scores.append(s)
    return scores


def fuse_hybrid_bm25_rrf(
    dense_scores: List[float],
    lexical_raw_scores: List[float],
    k: int = 35,
    dense_weight: float = 0.68,
    lexical_weight: float = 0.22,
    rrf_weight: float = 0.10,
) -> List[float]:
    """
    Fuse dense semantic cosine scores and Okapi BM25 lexical scores using
    Reciprocal Rank Fusion (RRF) calibrated back onto a [0, 1] scale so
    downstream relevance thresholds remain meaningful across small and large collections.
    """
    n = len(dense_scores)
    if n == 0:
        return []

    dense_order = sorted(range(n), key=lambda i: dense_scores[i], reverse=True)
    dense_rank = {idx: rank for rank, idx in enumerate(dense_order, start=1)}

    has_lexical = any(s > 0.0 for s in lexical_raw_scores)
    lex_order = sorted(range(n), key=lambda i: lexical_raw_scores[i], reverse=True)
    lex_rank = {idx: rank for rank, idx in enumerate(lex_order, start=1)}

    max_rrf = (0.60 / (k + 1.0)) + (0.40 / (k + 1.0))

    fused: List[float] = []
    for i in range(n):
        d = max(0.0, min(1.0, float(dense_scores[i])))
        bm = max(0.0, float(lexical_raw_scores[i]))
        # Smooth saturation for BM25 into [0, 1)
        bm_norm = bm / (bm + 1.6) if bm > 0.0 else 0.0

        # Only award RRF consensus bonus when there is real signal
        if d > 0.08 or bm_norm > 0.0:
            rrf_raw = (0.60 / (k + dense_rank[i])) + (
                (0.40 / (k + lex_rank[i])) if (has_lexical and bm > 0.0) else 0.0
            )
            rrf_norm = rrf_raw / max_rrf
        else:
            rrf_norm = 0.0

        score = dense_weight * d + lexical_weight * bm_norm + rrf_weight * rrf_norm
        fused.append(round(min(1.0, score), 4))
    return fused


class VectorDocument:
    def __init__(
        self,
        id: str,
        content: str,
        vector: List[float],
        metadata: Optional[Dict[str, Any]] = None,
        model_id: Optional[str] = None,
    ):
        self.id = id
        self.content = content
        self.vector = vector
        self.metadata = metadata or {}
        self.model_id = model_id
        self._local_vector: Optional[List[float]] = None


class InMemoryVectorStore:
    """
    Lightweight in-memory vector index with collection partitioning,
    dense cosine similarity, Okapi BM25 lexical scoring, and Reciprocal Rank Fusion (RRF).

    Each document remembers which embedding model produced its vector. A query
    is only compared against vectors from the same model; if a collection mixes
    models (for example the hosted model was briefly down during indexing), the
    whole collection is scored with the local model so rankings stay consistent.
    """

    def __init__(self, embedding_engine: Optional[EmbeddingEngine] = None):
        self.embedding_engine = embedding_engine or get_embedding_engine()
        self._collections: Dict[str, Dict[str, VectorDocument]] = {}

    def ensure_collection(self, collection_name: str) -> None:
        if collection_name not in self._collections:
            self._collections[collection_name] = {}

    def add_chunks(
        self,
        collection_name: str,
        chunks: List[TextChunk],
        vectors: Optional[List[List[float]]] = None,
        model_id: Optional[str] = None,
    ) -> int:
        """Add TextChunk instances. Pass precomputed vectors to avoid re-embedding."""
        self.ensure_collection(collection_name)
        if not chunks:
            return 0
        if vectors is None or len(vectors) != len(chunks):
            vectors, model_id = self.embedding_engine.encode_batch_with_model(
                [c.content for c in chunks],
                task_type="RETRIEVAL_DOCUMENT",
            )
        for chunk, vector in zip(chunks, vectors):
            self._collections[collection_name][chunk.id] = VectorDocument(
                id=chunk.id,
                content=chunk.content,
                vector=vector,
                metadata=chunk.metadata,
                model_id=model_id,
            )
        return len(chunks)

    def add_texts(
        self,
        collection_name: str,
        texts: List[str],
        metadatas: Optional[List[Dict[str, Any]]] = None,
        ids: Optional[List[str]] = None,
    ) -> int:
        """Directly add raw texts to a collection."""
        self.ensure_collection(collection_name)
        if not texts:
            return 0
        metas = metadatas or [{} for _ in texts]
        doc_ids = ids or [f"{collection_name}_{idx}" for idx in range(len(texts))]
        vectors, model_id = self.embedding_engine.encode_batch_with_model(
            texts,
            task_type="RETRIEVAL_DOCUMENT",
        )

        for i, text in enumerate(texts):
            self._collections[collection_name][doc_ids[i]] = VectorDocument(
                id=doc_ids[i],
                content=text,
                vector=vectors[i],
                metadata=metas[i],
                model_id=model_id,
            )
        return len(texts)

    def _local_vector(self, doc: VectorDocument) -> List[float]:
        if doc.model_id == self.embedding_engine.local_model_id:
            return doc.vector
        if doc._local_vector is None:
            doc._local_vector = self.embedding_engine.local_encode(doc.content)
        return doc._local_vector

    def similarity_search(
        self,
        collection_name: str,
        query: str,
        top_k: int = 3,
        min_score: float = 0.0,
    ) -> List[Dict[str, Any]]:
        """
        Score every document in the collection using Hybrid Dense + BM25 + RRF
        and return the top_k results.
        """
        collection = self._collections.get(collection_name)
        if not collection:
            return []

        docs = list(collection.values())
        model_ids = {d.model_id for d in docs}
        engine = self.embedding_engine

        query_vec: Optional[List[float]] = None
        use_local = True
        if len(model_ids) == 1:
            only_model = next(iter(model_ids))
            if only_model:
                encoded = engine.encode_for_model([query], only_model, task_type="RETRIEVAL_QUERY")
                if encoded:
                    query_vec = encoded[0]
                    use_local = only_model == engine.local_model_id

        if query_vec is None:
            query_vec = engine.local_encode(query)
            use_local = True

        dense_scores = [
            cosine(query_vec, self._local_vector(doc) if use_local else doc.vector)
            for doc in docs
        ]
        lexical_raw = bm25_scores(query, [doc.content for doc in docs])
        fused_scores = fuse_hybrid_bm25_rrf(dense_scores, lexical_raw)

        scored_results = []
        for doc, score in zip(docs, fused_scores):
            if score >= min_score:
                scored_results.append(
                    {
                        "id": doc.id,
                        "content": doc.content,
                        "metadata": doc.metadata,
                        "score": score,
                    }
                )

        scored_results.sort(key=lambda x: x["score"], reverse=True)
        return scored_results[:top_k]

    def collection_size(self, collection_name: str) -> int:
        return len(self._collections.get(collection_name, {}))

    def collection_model_ids(self, collection_name: str) -> List[str]:
        return sorted({d.model_id or "" for d in self._collections.get(collection_name, {}).values()})

    def list_collections(self) -> List[str]:
        return list(self._collections.keys())

    def delete_collection(self, collection_name: str) -> bool:
        if collection_name in self._collections:
            del self._collections[collection_name]
            return True
        return False

    def clear(self) -> None:
        self._collections.clear()


_default_vector_store: Optional[InMemoryVectorStore] = None


def get_vector_store() -> InMemoryVectorStore:
    global _default_vector_store
    if _default_vector_store is None:
        _default_vector_store = InMemoryVectorStore()
    return _default_vector_store
