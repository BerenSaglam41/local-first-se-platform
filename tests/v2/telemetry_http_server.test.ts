import { TelemetryAggregator } from '../../src/v2/application/telemetry/telemetry_aggregator';
import { TelemetryHttpServer } from '../../src/v2/infrastructure/dashboard/telemetry_http_server';

describe('live telemetry HTTP endpoint', () => {
  it('serves the same real snapshot used by the TUI', async () => {
    const server = new TelemetryHttpServer(new TelemetryAggregator());
    expect(await server.start(0)).toBe(true);

    const response = await fetch(server.getUrl()!);
    const body = await response.json() as any;

    expect(response.status).toBe(200);
    expect(body).toEqual(expect.objectContaining({
      dataSource: 'LIVE',
      systemHealth: expect.objectContaining({ kernelStatus: 'ONLINE' }),
      workerBriefings: [],
      teamDiscussion: [],
    }));
    await server.stop();
  });
});
