import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { storage } from "@/lib/finance/store";
import { getMobileSession } from "@/lib/mobile/session";
import { validPlan } from "@/lib/finance/decision";
import { bridgePostHeaderFailure } from "@/lib/listing/mercariBridge/postGuard";
import outputs from "@/amplify_outputs.json";
export const dynamic = "force-dynamic";
const address = {
  Bucket: outputs.storage.bucket_name,
  Key: "knowledge/management-finance/decision-settings-v1.json",
};
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
async function allowed() {
  const s = await getMobileSession();
  return s.ok && s.role === "ADMIN";
}
export async function GET() {
  if (!(await allowed())) return reply({}, 403);
  try {
    const r = await (await storage()).send(new GetObjectCommand(address));
    const data = JSON.parse(await r.Body!.transformToString());
    if (!validPlan(data) || !r.ETag) throw Error();
    return reply({ data, tag: r.ETag, at: r.LastModified });
  } catch (e) {
    return e instanceof Error && e.name === "NoSuchKey"
      ? reply({ data: {}, tag: null })
      : reply({}, 503);
  }
}
export async function PUT(req: Request) {
  if (
    !(await allowed()) ||
    bridgePostHeaderFailure({
      origin: req.headers.get("origin"),
      requestOrigin: new URL(req.url).origin,
      configuredPublicOrigin:
        process.env.BELLO_MOBILE_PUBLIC_ORIGIN ||
        process.env.MERCARI_BRIDGE_PUBLIC_ORIGIN,
      contentType: req.headers.get("content-type"),
      hasNextAction: req.headers.has("next-action"),
    }) ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return reply({}, 403);
  const body = await req.text();
  if (body.length > 500000) return reply({}, 413);
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    return reply({}, 400);
  }
  if (
    !value ||
    !validPlan(value.data) ||
    !(
      value.tag === null ||
      (typeof value.tag === "string" && /^"[a-f0-9-]+"$/i.test(value.tag))
    )
  )
    return reply({}, 422);
  try {
    const r = await (
      await storage()
    ).send(
      new PutObjectCommand({
        ...address,
        ContentType: "application/json",
        Body: JSON.stringify(value.data),
        ...(value.tag ? { IfMatch: value.tag } : { IfNoneMatch: "*" }),
      }),
    );
    if (!r.ETag) throw Error();
    return reply({ tag: r.ETag, at: new Date().toISOString() });
  } catch (e) {
    return reply(
      {},
      e instanceof Error && e.name === "PreconditionFailed" ? 409 : 503,
    );
  }
}
