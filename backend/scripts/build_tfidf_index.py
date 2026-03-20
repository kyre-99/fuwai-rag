"""Build BM25 TF-IDF index from case sections using jieba tokenization."""
import sys
import os
import math
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import jieba
from app.database import SessionLocal
from app.models.case import CaseSection, TfidfIndex


def tokenize(text: str):
    return [t.strip() for t in jieba.cut(text) if len(t.strip()) > 1]


def build_index():
    db = SessionLocal()
    try:
        sections = db.query(CaseSection).filter(
            CaseSection.content.isnot(None),
            CaseSection.section_type != "full_case",
        ).all()

        print(f"Processing {len(sections)} sections...")

        # Step 1: Tokenize and build term frequencies per section
        section_tokens = {}  # section_id → {term: count}
        doc_freq = defaultdict(int)  # term → number of docs containing it

        for sec in sections:
            if not sec.content:
                continue
            tokens = tokenize(sec.content)
            tf = defaultdict(int)
            for tok in tokens:
                tf[tok] += 1
            section_tokens[str(sec.id)] = dict(tf)
            for term in tf:
                doc_freq[term] += 1

        N = len(sections)
        print(f"Total unique terms: {len(doc_freq)}")

        # Step 2: Compute BM25 IDF
        idf_map = {}
        for term, df in doc_freq.items():
            idf_map[term] = math.log((N - df + 0.5) / (df + 0.5) + 1)

        # Step 3: Update tfidf_vector for each section (top-200 terms by BM25 weight)
        avg_dl = sum(
            sum(tf.values()) for tf in section_tokens.values()
        ) / max(len(section_tokens), 1)

        BM25_K1 = 1.5
        BM25_B = 0.75

        for sec in sections:
            tf_map = section_tokens.get(str(sec.id), {})
            doc_len = sum(tf_map.values())
            if not tf_map:
                continue

            bm25_vec = {}
            for term, tf in tf_map.items():
                idf = idf_map.get(term, 0.0)
                numerator = tf * (BM25_K1 + 1)
                denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * doc_len / max(avg_dl, 1))
                bm25_vec[term] = idf * (numerator / max(denominator, 1e-9))

            # Keep top 200
            top200 = dict(sorted(bm25_vec.items(), key=lambda x: x[1], reverse=True)[:200])
            sec.tfidf_vector = top200

        db.flush()

        # Step 4: Upsert tfidf_index table
        existing_terms = {t.term: t for t in db.query(TfidfIndex).all()}
        for term, df in doc_freq.items():
            idf = idf_map[term]
            if term in existing_terms:
                existing_terms[term].doc_freq = df
                existing_terms[term].idf = idf
            else:
                db.add(TfidfIndex(term=term, doc_freq=df, idf=idf))

        db.commit()
        print("TF-IDF index built and saved.")
    except Exception as e:
        db.rollback()
        print(f"ERROR: {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    build_index()
