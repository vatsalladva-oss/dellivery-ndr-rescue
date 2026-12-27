// A takeover can remove the open shipment from the filtered queue.
export function inboxSelection(selected: number, items?: readonly {id: number}[]) {
  return selected || items?.[0]?.id
}
