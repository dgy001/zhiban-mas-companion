// Keep workers occupied when one file takes longer, and settle active writes
// before returning an error so a restart never races outstanding persistence.
export async function workQueue(items, concurrency, process) {
  let cursor = 0, failure;
  const output = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!failure) {
      const index = cursor++;
      if (index >= items.length) return;
      try { output[index] = await process(items[index], index); }
      catch (error) { failure ||= error; }
    }
  }));
  if (failure) throw failure;
  return output;
}
