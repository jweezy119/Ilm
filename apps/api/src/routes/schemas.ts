/**
 * Request schemas shared by more than one route module.
 *
 * A schema lives here rather than in the module that first used it when a
 * second module validates the same shape. Two copies is how the passage cap
 * once came to disagree between the API and the web client.
 */

import { z } from 'zod';
import { TextIdSchema, RecommendationWeightsInputSchema, PassageKeySchema as SharedPassageKeySchema } from '@ilm/shared';

export const SearchBodySchema = z.object({
query: z.string().min(1).max(500),
intent: z.enum(['comparison', 'explanation', 'thematic_study', 'linguistic_analysis', 'cross_reference', 'reading', 'unknown']).optional(),
filters: z
  .object({
    texts: z.array(TextIdSchema).max(50).optional(),
    books: z.array(z.string().max(100)).max(50).optional(),
    chapters: z.array(z.number().int().positive()).max(50).optional(),
    languages: z.array(z.enum(['arabic', 'hebrew', 'aramaic', 'greek', 'english'])).max(50).optional(),
    themes: z.array(z.string().max(100)).max(50).optional(),
  })
  .optional(),
limit: z.number().int().positive().max(50).default(20),
offset: z.number().int().nonnegative().max(5000).default(0),
includeScores: z.boolean().default(true),
// One extra Jev request per search; turn it off for cheap literal search.
semantic: z.boolean().default(true),
expand: z.boolean().default(true),
});

export const PassageKeySchema = SharedPassageKeySchema;

export const RecommendationBodySchema = z.object({
  passageId: z.string().min(1).optional(),
  passageKey: PassageKeySchema.optional(),
  locale: z.string().min(2).max(16).optional(),
  weights: RecommendationWeightsInputSchema.optional(),
limit: z.number().int().positive().max(25).default(10),
excludeTexts: z.array(TextIdSchema).optional(),
excludeSameBook: z.boolean().default(false),
minScore: z.number().min(0).max(1).default(0.15),
}).refine((v) => Boolean(v.passageId || v.passageKey), {
  message: 'passageId or passageKey is required',
});

// The comparison body is validated by the shared schema rather than a second copy
// here. Two copies is how the passage cap came to disagree with the one the web
// client enforces.

export const WeightsBodySchema = z
.object({
  thematic: z.number().min(0).max(1),
  linguistic: z.number().min(0).max(1),
  historical: z.number().min(0).max(1),
  narrative: z.number().min(0).max(1),
  theological: z.number().min(0).max(1),
})
.refine((w) => Math.abs(w.thematic + w.linguistic + w.historical + w.narrative + w.theological - 1) < 0.02, {
  message: 'Weights must sum to 1.0',
});
