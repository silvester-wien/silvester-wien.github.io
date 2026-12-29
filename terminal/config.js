/* Einstellungen des Bestellterminals. Öffentlich lesbar: Der Schlüssel des Stands steht NICHT hier, sondern nur im Link
   der beiden iPads. Der unten eingetragene „publishable key“ ist für Websites gedacht und öffnet allein nichts. */
window.STAND = {
  api: 'https://nwvnenbixvnnrhjekaut.supabase.co/rest/v1/rpc/stand_sync',
  ws: 'wss://nwvnenbixvnnrhjekaut.supabase.co/realtime/v1/websocket',
  apikey: 'sb_publishable_HFxUcNgXHl-fBT9QQ220tg_a-NbdAup',
  local: false,
  pagers: 30,
  // Preise in Cent. Änderungen an der Kasse (Einstellungen) gelten vor dieser Liste.
  products: [
    { id: 'classic-chocolate', name: 'Classic Chocolate', price: 990, img: 'classic-chocolate', color: '#6b3a2a' },
    { id: 'bueno-x-nutella', name: 'Bueno x Nutella', price: 1290, img: 'bueno-x-nutella', color: '#d9b48a' },
    { id: 'dubai-cone', name: 'Dubai Cone', price: 1290, img: 'dubai-cone', color: '#a9b545' },
    { id: 'white-lotus-dream', name: 'White Lotus Dream', price: 1290, img: 'white-lotus-dream', color: '#b5622f' }
  ]
};
