import { prisma } from "../config/env.js";
import type { z } from "zod";
import type { vehiclePolicyBody, vehicleTaxBody, vehicleMaintenanceBody, vehicleInspectionBody, vehicleTollTagBody, fuelBody, tireBody, tireChangeBody, identityBody } from "../schemas/vehicle-record.schema.js";
export class VehicleRecordRepository {
  findVehicle(vehicleId: number) { return prisma.vehicle.findUnique({where:{id:vehicleId},select:{id:true,plate:true,brandModel:true,registrationOwner:true,lastKnownKm:true}}); }
  updateIdentity(vehicleId:number, data:z.output<typeof identityBody>) { return prisma.vehicle.update({where:{id:vehicleId},data,select:{id:true,plate:true,brandModel:true,registrationOwner:true,lastKnownKm:true}}); }
  listvehiclePolicy(vehicleId:number) { return prisma.vehiclePolicy.findMany({where:{vehicleId},orderBy:[{endDate:"desc"},{id:"desc"}]}); }
  createvehiclePolicy(vehicleId:number,data:z.output<typeof vehiclePolicyBody>) { return prisma.vehiclePolicy.create({data:{...data,vehicleId}}); }
  updatevehiclePolicy(vehicleId:number,id:number,data:z.output<typeof vehiclePolicyBody>) { return prisma.vehiclePolicy.update({where:{id,vehicleId},data}); }
  deletevehiclePolicy(vehicleId:number,id:number) { return prisma.vehiclePolicy.delete({where:{id,vehicleId}}); }
  listvehicleTax(vehicleId:number) { return prisma.vehicleTax.findMany({where:{vehicleId},orderBy:[{dueDate:"desc"},{id:"desc"}]}); }
  createvehicleTax(vehicleId:number,data:z.output<typeof vehicleTaxBody>) { return prisma.vehicleTax.create({data:{...data,vehicleId}}); }
  updatevehicleTax(vehicleId:number,id:number,data:z.output<typeof vehicleTaxBody>) { return prisma.vehicleTax.update({where:{id,vehicleId},data}); }
  deletevehicleTax(vehicleId:number,id:number) { return prisma.vehicleTax.delete({where:{id,vehicleId}}); }
  listvehicleMaintenance(vehicleId:number) { return prisma.vehicleMaintenance.findMany({where:{vehicleId},orderBy:[{date:"desc"},{id:"desc"}]}); }
  createvehicleMaintenance(vehicleId:number,data:z.output<typeof vehicleMaintenanceBody>) { return prisma.vehicleMaintenance.create({data:{...data,vehicleId}}); }
  updatevehicleMaintenance(vehicleId:number,id:number,data:z.output<typeof vehicleMaintenanceBody>) { return prisma.vehicleMaintenance.update({where:{id,vehicleId},data}); }
  deletevehicleMaintenance(vehicleId:number,id:number) { return prisma.vehicleMaintenance.delete({where:{id,vehicleId}}); }
  listvehicleInspection(vehicleId:number) { return prisma.vehicleInspection.findMany({where:{vehicleId},orderBy:[{date:"desc"},{id:"desc"}]}); }
  createvehicleInspection(vehicleId:number,data:z.output<typeof vehicleInspectionBody>) { return prisma.vehicleInspection.create({data:{...data,vehicleId}}); }
  updatevehicleInspection(vehicleId:number,id:number,data:z.output<typeof vehicleInspectionBody>) { return prisma.vehicleInspection.update({where:{id,vehicleId},data}); }
  deletevehicleInspection(vehicleId:number,id:number) { return prisma.vehicleInspection.delete({where:{id,vehicleId}}); }
  listvehicleTollTag(vehicleId:number) { return prisma.vehicleTollTag.findMany({where:{vehicleId},orderBy:[{createdAt:"desc"},{id:"desc"}]}); }
  createvehicleTollTag(vehicleId:number,data:z.output<typeof vehicleTollTagBody>) { return prisma.vehicleTollTag.create({data:{...data,vehicleId}}); }
  updatevehicleTollTag(vehicleId:number,id:number,data:z.output<typeof vehicleTollTagBody>) { return prisma.vehicleTollTag.update({where:{id,vehicleId},data}); }
  deletevehicleTollTag(vehicleId:number,id:number) { return prisma.vehicleTollTag.delete({where:{id,vehicleId}}); }
  getFuel(vehicleId:number) { return prisma.vehicleFuelProfile.findUnique({where:{vehicleId}}); }
  saveFuel(vehicleId:number,data:z.output<typeof fuelBody>) { return prisma.vehicleFuelProfile.upsert({where:{vehicleId},create:{...data,vehicleId},update:data}); }
  getTires(vehicleId:number) { return prisma.vehicleTireProfile.findUnique({where:{vehicleId},include:{changes:{orderBy:[{date:"desc"},{id:"desc"}]}}}); }
  saveTires(vehicleId:number,data:z.output<typeof tireBody>) { return prisma.vehicleTireProfile.upsert({where:{vehicleId},create:{...data,vehicleId},update:data}); }
  async createTireChange(vehicleId:number,data:z.output<typeof tireChangeBody>) {
    return prisma.$transaction(async tx => {
      const profile = await tx.vehicleTireProfile.findUniqueOrThrow({where:{vehicleId}});
      return tx.vehicleTireChange.create({data:{...data,profileId:profile.id}});
    });
  }
  updateTireChange(vehicleId:number,id:number,data:z.output<typeof tireChangeBody>) { return prisma.vehicleTireChange.update({where:{id,profile:{vehicleId}},data}); }
  deleteTireChange(vehicleId:number,id:number) { return prisma.vehicleTireChange.delete({where:{id,profile:{vehicleId}}}); }
  /**
   * Bildirim adayları (yalnızca aktif araçlar): bitişi `until` gününe kadar olan poliçeler,
   * vadesi gelen ödenmemiş vergiler ve geçerliliği biten muayeneler.
   */
  findAlertCandidates(until: Date) {
    const vehicle = { select: { id: true, plate: true, brandModel: true, registrationOwner: true } } as const;
    return Promise.all([
      prisma.vehiclePolicy.findMany({ where: { endDate: { lte: until }, vehicle: { isActive: true } }, include: { vehicle } }),
      prisma.vehicleTax.findMany({ where: { isPaid: false, dueDate: { lte: until }, vehicle: { isActive: true } }, include: { vehicle } }),
      prisma.vehicleInspection.findMany({ where: { validUntil: { lte: until }, vehicle: { isActive: true } }, include: { vehicle } }),
    ]);
  }
  /**
   * Yaklaşanlar sayfası: bütün araçların ruhsat sahibi firması ile poliçe, vergi ve
   * muayene kayıtları. Araç başına ayrı istek yerine tek seferde (4 sorgu) okunur.
   * Satırlar, araç bazlı liste uçlarıyla aynı biçimdedir.
   */
  findUpcomingSources() {
    return Promise.all([
      prisma.vehicle.findMany({ select: { id: true, registrationOwner: true } }),
      prisma.vehiclePolicy.findMany({ orderBy: [{ endDate: "desc" }, { id: "desc" }] }),
      prisma.vehicleTax.findMany({ orderBy: [{ dueDate: "desc" }, { id: "desc" }] }),
      prisma.vehicleInspection.findMany({ orderBy: [{ date: "desc" }, { id: "desc" }] }),
    ]);
  }
  /** "Yenilendi mi?" kontrolü için bu araçların bütün poliçe ve muayene tarihleri */
  findRenewalDates(vehicleIds: number[]) {
    return Promise.all([
      prisma.vehiclePolicy.findMany({ where: { vehicleId: { in: vehicleIds } }, select: { id: true, vehicleId: true, type: true, startDate: true, endDate: true } }),
      prisma.vehicleInspection.findMany({ where: { vehicleId: { in: vehicleIds } }, select: { id: true, vehicleId: true, date: true, validUntil: true } }),
    ]);
  }
}
