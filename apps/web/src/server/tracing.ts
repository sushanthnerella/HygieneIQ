import { SpanStatusCode, trace } from '@opentelemetry/api';

/** Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set. Shows one request's path: the route, then each database query under it. */
export async function startTracing() {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  const [{ NodeTracerProvider, BatchSpanProcessor }, { OTLPTraceExporter }, { resourceFromAttributes }, { registerInstrumentations }, { PrismaInstrumentation }] = await Promise.all([
    import('@opentelemetry/sdk-trace-node'), import('@opentelemetry/exporter-trace-otlp-http'), import('@opentelemetry/resources'), import('@opentelemetry/instrumentation'), import('@prisma/instrumentation'),
  ]);
  new NodeTracerProvider({ resource: resourceFromAttributes({ 'service.name': 'hygieneiq-web' }), spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())] }).register();
  registerInstrumentations({ instrumentations: [new PrismaInstrumentation()] });
}
export function traced<T>(name: string, attributes: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  return trace.getTracer('hygieneiq').startActiveSpan(name, { attributes }, async (span) => {
    try { return await fn(); }
    catch (e) { span.setStatus({ code: SpanStatusCode.ERROR }); throw e; }
    finally { span.end(); }
  });
}
