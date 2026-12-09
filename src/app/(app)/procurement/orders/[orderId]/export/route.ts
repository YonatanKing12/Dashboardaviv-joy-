/** הזמנה שמורה כקובץ אקסל, לשליחה לספק. אותה הזמנה שעמוד ההזמנה מציג. */
import { requireModule } from "@/lib/auth";
import { writeXlsx, xlsxResponse } from "@/lib/excel";
import { orderExportTable } from "@/modules/procurement/export";
import { getOrder } from "@/modules/procurement/queries";

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  await requireModule("procurement");
  const id = Number((await params).orderId);
  const order = Number.isInteger(id) && id > 0 ? await getOrder(id) : null;
  if (!order) {
    return new Response("ההזמנה לא נמצאה.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return xlsxResponse(await writeXlsx(orderExportTable(order)), `order-${order.id}.xlsx`);
}
