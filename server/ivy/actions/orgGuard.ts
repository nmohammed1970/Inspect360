import { storage } from "../../storage";

export class ActionDeniedError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
    this.name = "ActionDeniedError";
  }
}

export async function requireMaintenanceInOrg(maintenanceId: string, organizationId: string) {
  const mr = await storage.getMaintenanceRequest(maintenanceId);
  if (!mr) throw new ActionDeniedError("Maintenance request not found", 404);
  if (mr.organizationId !== organizationId) {
    throw new ActionDeniedError("Maintenance request outside organisation");
  }
  return mr;
}

export async function requireWorkOrderInOrg(workOrderId: string, organizationId: string) {
  const wo = await storage.getWorkOrder(workOrderId);
  if (!wo) throw new ActionDeniedError("Work order not found", 404);
  if (wo.organizationId !== organizationId) {
    throw new ActionDeniedError("Work order outside organisation");
  }
  return wo;
}

export async function requireInspectionInOrg(inspectionId: string, organizationId: string) {
  const inspection = await storage.getInspection(inspectionId);
  if (!inspection) throw new ActionDeniedError("Inspection not found", 404);
  if ((inspection as any).organizationId && (inspection as any).organizationId !== organizationId) {
    throw new ActionDeniedError("Inspection outside organisation");
  }
  if (inspection.propertyId) {
    const property = await storage.getProperty(inspection.propertyId);
    if (!property || property.organizationId !== organizationId) {
      throw new ActionDeniedError("Inspection outside organisation");
    }
  }
  return inspection;
}

export async function requirePropertyInOrg(propertyId: string, organizationId: string) {
  const property = await storage.getProperty(propertyId);
  if (!property) throw new ActionDeniedError("Property not found", 404);
  if (property.organizationId !== organizationId) {
    throw new ActionDeniedError("Property outside organisation");
  }
  return property;
}

export async function requireBlockInOrg(blockId: string, organizationId: string) {
  const block = await storage.getBlock(blockId);
  if (!block) throw new ActionDeniedError("Block not found", 404);
  if (block.organizationId !== organizationId) {
    throw new ActionDeniedError("Block outside organisation");
  }
  return block;
}

export async function requireComplianceInOrg(documentId: string, organizationId: string) {
  const doc = await storage.getComplianceDocument(documentId);
  if (!doc) throw new ActionDeniedError("Compliance document not found", 404);
  if ((doc as any).organizationId && (doc as any).organizationId !== organizationId) {
    throw new ActionDeniedError("Compliance document outside organisation");
  }
  if (doc.propertyId) {
    const property = await storage.getProperty(doc.propertyId);
    if (!property || property.organizationId !== organizationId) {
      throw new ActionDeniedError("Compliance document outside organisation");
    }
  }
  return doc;
}

export async function requireUserInOrg(userId: string, organizationId: string) {
  const user = await storage.getUser(userId);
  if (!user) throw new ActionDeniedError("User not found", 404);
  if (user.organizationId !== organizationId) {
    throw new ActionDeniedError("Assignee outside organisation");
  }
  return user;
}
