import { Request, Response } from "express";
import { PrismaClient, ClearanceStatus, ApprovalStatus } from "@prisma/client";

const prisma = new PrismaClient();

export class ClearanceService {
  /**
   * Submit clearance approval/rejection
   */
  static async submitClearance(req: Request, res: Response) {
    try {
      const {
        studentId,
        departmentId,
        status,
        comments,
        staffSignature,
        stampImage,
        schoolId,
        userId,
      } = req.body;

      if (!studentId || !departmentId || !status || !schoolId) {
        return res.status(400).json({
          success: false,
          message: "Missing required fields",
        });
      }

      // Check if clearance record exists
      let clearance = await prisma.clearance.findFirst({
        where: {
          studentId,
          departmentId,
        },
      });

      if (!clearance) {
        // Create new clearance record
        clearance = await prisma.clearance.create({
          data: {
            studentId,
            departmentId,
            schoolId,
            status: status as ApprovalStatus,
            comments: comments || null,
            approvedByUserId: status === ApprovalStatus.APPROVED ? userId : null,
            approvalDate:
              status === ApprovalStatus.APPROVED ? new Date() : null,
            staffSignature: staffSignature || null,
            stampImage: stampImage || null,
          },
        });
      } else {
        // Update existing clearance record
        clearance = await prisma.clearance.update({
          where: { id: clearance.id },
          data: {
            status: status as ApprovalStatus,
            comments: comments || clearance.comments,
            approvedByUserId: status === ApprovalStatus.APPROVED ? userId : null,
            approvalDate:
              status === ApprovalStatus.APPROVED ? new Date() : clearance.approvalDate,
            staffSignature: staffSignature || clearance.staffSignature,
            stampImage: stampImage || clearance.stampImage,
          },
        });
      }

      // Update student clearance status
      await ClearanceService.updateStudentClearanceStatus(studentId, schoolId);

      // Log activity
      await prisma.activityLog.create({
        data: {
          action: "SUBMIT_CLEARANCE",
          entityType: "CLEARANCE",
          entityId: clearance.id,
          userId: userId || "system",
          studentId,
          schoolId,
          description: `Clearance ${status} for student`,
        },
      });

      res.status(200).json({
        success: true,
        message: `Clearance ${status.toLowerCase()} successfully`,
        data: clearance,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to submit clearance",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Get clearances for a student
   */
  static async getStudentClearances(req: Request, res: Response) {
    try {
      const { studentId } = req.params;

      const clearances = await prisma.clearance.findMany({
        where: { studentId },
        include: {
          department: true,
          approvedBy: { select: { fullName: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      res.status(200).json({
        success: true,
        data: clearances,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch clearances",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Get all clearances with filters
   */
  static async getAllClearances(req: Request, res: Response) {
    try {
      const {
        schoolId,
        departmentId,
        status,
        limit = 20,
        offset = 0,
      } = req.query;

      if (!schoolId) {
        return res.status(400).json({
          success: false,
          message: "School ID is required",
        });
      }

      const clearances = await prisma.clearance.findMany({
        where: {
          schoolId: schoolId as string,
          ...(departmentId && { departmentId: departmentId as string }),
          ...(status && { status: status as ApprovalStatus }),
        },
        include: {
          student: { select: { fullName: true, studentId: true } },
          department: { select: { name: true } },
          approvedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: parseInt(limit as string),
        skip: parseInt(offset as string),
      });

      const total = await prisma.clearance.count({
        where: {
          schoolId: schoolId as string,
          ...(departmentId && { departmentId: departmentId as string }),
          ...(status && { status: status as ApprovalStatus }),
        },
      });

      res.status(200).json({
        success: true,
        data: clearances,
        pagination: {
          total,
          limit: parseInt(limit as string),
          offset: parseInt(offset as string),
        },
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch clearances",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Get pending approvals by department
   */
  static async getPendingByDepartment(req: Request, res: Response) {
    try {
      const { departmentId } = req.params;

      const pendingClearances = await prisma.clearance.findMany({
        where: {
          departmentId,
          status: ApprovalStatus.PENDING,
        },
        include: {
          student: { select: { fullName: true, studentId: true, class: true } },
          department: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      });

      res.status(200).json({
        success: true,
        data: pendingClearances,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch pending approvals",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Get clearance summary by department
   */
  static async getClearanceSummary(req: Request, res: Response) {
    try {
      const { schoolId } = req.query;

      if (!schoolId) {
        return res.status(400).json({
          success: false,
          message: "School ID is required",
        });
      }

      const departments = await prisma.department.findMany({
        where: { schoolId: schoolId as string },
        include: {
          clearances: {
            select: { status: true },
          },
        },
      });

      const summary = departments.map((dept) => {
        const approved = dept.clearances.filter(
          (c) => c.status === ApprovalStatus.APPROVED
        ).length;
        const rejected = dept.clearances.filter(
          (c) => c.status === ApprovalStatus.REJECTED
        ).length;
        const pending = dept.clearances.filter(
          (c) => c.status === ApprovalStatus.PENDING
        ).length;
        const underReview = dept.clearances.filter(
          (c) => c.status === ApprovalStatus.UNDER_REVIEW
        ).length;

        const total = dept.clearances.length;
        const approvalRate = total > 0 ? Math.round((approved / total) * 100) : 0;

        return {
          department: dept.name,
          approved,
          rejected,
          pending,
          underReview,
          total,
          approvalRate,
        };
      });

      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Failed to fetch clearance summary",
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /**
   * Update student clearance status based on department approvals
   */
  static async updateStudentClearanceStatus(
    studentId: string,
    schoolId: string
  ): Promise<ClearanceStatus> {
    try {
      const departments = await prisma.department.findMany({
        where: { schoolId },
      });

      const clearances = await prisma.clearance.findMany({
        where: { studentId },
      });

      if (clearances.length === 0) {
        return ClearanceStatus.PENDING;
      }

      const approved = clearances.filter(
        (c) => c.status === ApprovalStatus.APPROVED
      ).length;
      const rejected = clearances.filter(
        (c) => c.status === ApprovalStatus.REJECTED
      ).length;

      let status: ClearanceStatus;

      if (rejected > 0) {
        status = ClearanceStatus.NOT_CLEARED;
      } else if (approved === departments.length) {
        status = ClearanceStatus.FULLY_CLEARED;
      } else if (approved > 0) {
        status = ClearanceStatus.PARTIALLY_CLEARED;
      } else {
        status = ClearanceStatus.PENDING;
      }

      // Update student clearance status
      await prisma.student.update({
        where: { id: studentId },
        data: { clearanceStatus: status },
      });

      return status;
    } catch (error) {
      console.error("Failed to update student clearance status:", error);
      throw error;
    }
  }
}

export default ClearanceService;
