import { Body, Controller, Post } from '@nestjs/common';
import { PhoneService } from './app.service';

@Controller('phone')
export class PhoneController {
  constructor(private readonly phoneService: PhoneService) {}

  @Post('call-log-list')
  async getCallLogs(@Body() body: any) {
    const data = await this.phoneService.getCallLogList(body);

    
    console.log(JSON.stringify(data, null, 2));

    return {
      status: 200,
      error: null,
      data,
    };
  }
}