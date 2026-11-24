import assert from "node:assert/strict";
import test from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { deliveryMessage, finishDelivery, parkDelivery, readDelivery } from "./delivery.ts";

test("el enlace corto entrega la credencial solo a su titular", async () => {
  const holder = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  const parked = parkDelivery({ jwt: "credencial-de-prueba", holder: holder.address });
  const signature = await holder.signMessage({ message: deliveryMessage(parked.token) });
  assert.equal(await readDelivery(parked.token, signature), "credencial-de-prueba");
  const wrong = await other.signMessage({ message: deliveryMessage(parked.token) });
  await assert.rejects(() => readDelivery(parked.token, wrong), /otra cartera/);
  await finishDelivery(parked.token, signature);
  await assert.rejects(() => readDelivery(parked.token, signature), /ya no está/);
});
