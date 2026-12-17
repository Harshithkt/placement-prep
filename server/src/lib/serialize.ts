import { deriveStatus } from '../models/index.js';

/** Normalize an item (doc or lean) to a plain JSON object with `id` and derived `status`. */
export function serializeItem(raw: any) {
  const o = typeof raw?.toObject === 'function' ? raw.toObject({ virtuals: false }) : { ...raw };
  const id = String(o._id);
  delete o.__v;
  delete o.id;
  return {
    ...o,
    _id: id,
    id,
    topicId: o.topicId ? String(o.topicId) : null,
    status: deriveStatus(o),
  };
}
