import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { callQuery } from './query.js'; // same query file

@Injectable()
export class PhoneService {
  constructor(private dataSource: DataSource) {}

  async getCallLogList(body: any) {
    try {
      const { sql, params } = callQuery(body);

      const result = await this.dataSource.query(sql, params);

      console.log(result)

      const raw = result[0]?.response || {};

      
      const formattedCalls = (raw.calls || []).map((call) => ({
        id: call.id,
        answerStatus: call.answerstatus,
        direction: call.direction,
        duration: call.duration?.toString(),
        source: call.source,
        readCallStatus: call.readcallstatus,
        isQualified: call.isqualified ?? "",
        isFirstTime: false,
        startTime: call.starttime,

        extension: {
          name: call.extension?.name || "",
          number: call.extension?.number || "",
        },

        sourceNumber: {
          name: call.sourcenumber?.name || "",
          number: call.sourcenumber?.number || "",
        },

        contactDetails: {
          name: call.contactdetail?.name || " ",
          number: call.contactdetail?.number || "",
        },

        tags: call.tags || null,
      }));

      return {
        PHONE_SVC_PhoneService_GetPhone: {
          data: {
            answerStatusCounts: raw.answerStatusCounts || [],
            calls: formattedCalls,
            durationCounts: raw.durationCounts || [],
            extensionCounts: raw.extensionCounts || [],
            numbersCounts: raw.numbersCounts || [],
            sourceCounts: raw.sourceCounts || [],
            tagsCounts: raw.tagsCounts || [],
            conversationTypeCounts: [],
            totalCount: raw.totalCount || 0,
          },
        },
      };
    } catch (error) {
      throw new Error(error.message);
    }
  }
}