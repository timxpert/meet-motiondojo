import { useEffect, useMemo, useRef, useState } from 'react';
import type { Faces } from '@/lib/types';
import type { Peer } from '@/video';

/** Puts each person's Connect name and photo on them. The server's answer replaces
    the name their browser sent, so nobody can come in as someone else. */
export function useFaces(peers: Peer[], load: () => Promise<Faces>) {
  const [faces, setFaces] = useState<Faces>({});
  const asked = useRef(new Set<string>());
  const loading = useRef(load);
  loading.current = load;
  const strangers = peers.map((p) => p.person).filter((id) => id && !faces[id] && !asked.current.has(id)).sort().join();
  useEffect(() => {
    if (!strangers) return;
    // At once the first time; after that a few people at a time, so 100 arrivals aren't 100 requests from everyone
    const t = setTimeout(() => {
      const ids = strangers.split(',');
      ids.forEach((id) => asked.current.add(id));
      loading.current().then(setFaces, () => {
        ids.forEach((id) => asked.current.delete(id));
        setTimeout(() => setFaces((f) => ({ ...f })), 10_000); // look again later
      });
    }, asked.current.size ? 3000 + Math.random() * 5000 : 0);
    return () => clearTimeout(t);
  }, [strangers]);
  const known = useMemo(() => peers.map((p) => (faces[p.person] ? { ...p, ...faces[p.person] } : p)), [peers, faces]);
  return { peers: known, faces };
}
