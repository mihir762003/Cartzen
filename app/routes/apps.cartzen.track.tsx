import type { ActionFunctionArgs } from "react-router";

import { handleTrackEventRequest } from "../modules/analytics/track.server";

export const action = async ({ request }: ActionFunctionArgs) =>
  handleTrackEventRequest(request);
