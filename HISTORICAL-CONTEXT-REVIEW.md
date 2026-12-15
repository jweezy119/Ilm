# Historical context review

The dating behind the provenance card is curated reference data
(`apps/api/data/historical-context.json`). Every claim carries a basis and a
source, but none has been checked by a specialist, and the card marks them
**unreviewed** until one is.

A claim counts as reviewed when someone qualified has checked all three:

1. the **range** (start and end years),
2. the **basis** (`scholarly_consensus`, `traditional`, `disputed`, `extant_witness`),
3. the **source** — ideally an edition or page, not a general title.

Record the decision in the claim's own `review` object:

```json
"review": { "status": "reviewed", "reviewer": "Name", "reviewedAt": "2026-01-31" }
```

`npm run review-dating` prints coverage and the unreviewed claims. Validation is
part of loading the file: a claim marked `reviewed` without a reviewer or a date
is rejected, so the label cannot be set by accident.

## Claims

| Where | Claim | Range | Basis | Source | Review |
| --- | --- | --- | --- | --- | --- |
| quran (corpus) | Revelation to Muhammad, 610–632 CE (traditional) | 610 CE – 632 CE | traditional | Watt & Bell, Introduction to the Qur'an (1970) | unreviewed |
| quran (corpus) | Extant manuscript witnesses (7th–8th century) | 650 CE – 800 CE | extant_witness | Sadeghi & Goudarzi, 'Ṣanʿāʾ 1 and the Qurʾān's Text', Arabica 59 (2012) | unreviewed |
| torah:Genesis | Critical scholarship: layered composition | 1000 BCE – 400 BCE | disputed | Coogan & Chapman, A Brief Introduction to the Old Testament | unreviewed |
| torah:Genesis | Traditional attribution to Moses | 1400 BCE – 1200 BCE | traditional | Deuteronomy 31:9; Babylonian Talmud, Bava Batra 14b | unreviewed |
| torah:Exodus | Critical scholarship: layered composition | 950 BCE – 400 BCE | disputed | Coogan & Chapman, A Brief Introduction to the Old Testament | unreviewed |
| torah:Exodus | Traditional attribution to Moses | 1400 BCE – 1200 BCE | traditional | Deuteronomy 31:9; Babylonian Talmud, Bava Batra 14b | unreviewed |
| torah:Leviticus | Critical scholarship: priestly material | 700 BCE – 400 BCE | disputed | Coogan & Chapman, A Brief Introduction to the Old Testament | unreviewed |
| torah:Leviticus | Traditional attribution to Moses | 1400 BCE – 1200 BCE | traditional | Deuteronomy 31:9; Babylonian Talmud, Bava Batra 14b | unreviewed |
| torah:Numbers | Critical scholarship: layered composition | 700 BCE – 400 BCE | disputed | Coogan & Chapman, A Brief Introduction to the Old Testament | unreviewed |
| torah:Numbers | Traditional attribution to Moses | 1400 BCE – 1200 BCE | traditional | Deuteronomy 31:9; Babylonian Talmud, Bava Batra 14b | unreviewed |
| torah:Deuteronomy | Critical scholarship: core dated to the 7th century BCE | 700 BCE – 500 BCE | disputed | Coogan & Chapman, A Brief Introduction to the Old Testament | unreviewed |
| torah:Deuteronomy | Traditional attribution to Moses | 1400 BCE – 1200 BCE | traditional | Deuteronomy 31:9; Babylonian Talmud, Bava Batra 14b | unreviewed |
| nt (corpus) | Earliest papyri and great codices | 125 CE – 400 CE | extant_witness | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Matthew | Critical consensus | 80 CE – 95 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Mark | Critical consensus | 65 CE – 75 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Luke | Critical consensus | 80 CE – 100 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:John | Critical consensus | 90 CE – 110 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Acts | Critical consensus | 80 CE – 100 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Romans | Critical consensus | 56 CE – 58 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:1 Corinthians | Critical consensus | 53 CE – 55 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:2 Corinthians | Critical consensus | 55 CE – 57 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Galatians | Date disputed (early and late datings argued) | 50 CE – 58 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Ephesians | Authorship and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Philippians | Critical consensus | 60 CE – 62 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Colossians | Authorship and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:1 Thessalonians | Critical consensus | 50 CE – 51 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:2 Thessalonians | Authorship and date disputed | 51 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:1 Timothy | Authorship and date disputed | 90 CE – 110 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:2 Timothy | Authorship and date disputed | 90 CE – 110 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Titus | Authorship and date disputed | 90 CE – 110 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Philemon | Critical consensus | 60 CE – 62 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Hebrews | Author and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:James | Authorship and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:1 Peter | Authorship and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:2 Peter | Authorship and date disputed (likely latest NT writing) | 100 CE – 130 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:1 John | Critical consensus | 90 CE – 110 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:2 John | Critical consensus | 90 CE – 110 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:3 John | Critical consensus | 90 CE – 110 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Jude | Authorship and date disputed | 60 CE – 90 CE | disputed | Brown, An Introduction to the New Testament (1997) | unreviewed |
| nt:Revelation | Critical consensus | 90 CE – 96 CE | scholarly_consensus | Brown, An Introduction to the New Testament (1997) | unreviewed |
