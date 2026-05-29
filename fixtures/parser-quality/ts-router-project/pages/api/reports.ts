import { ReportCreateRequest, ReportCreateResponse } from "../../src/schemas/report-contract";

export default function reportsApiHandler(req, res) {
  const payload: ReportCreateRequest = req.body;
  const response: ReportCreateResponse = { reportId: payload.workspaceId };
  res.json(response);
}
