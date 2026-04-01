import { Test, TestingModule } from '@nestjs/testing';
import { PhoneController } from './app.controller';
import { PhoneService } from './app.service';
import { DataSource } from 'typeorm';

describe('PhoneController', () => {
  let appController: PhoneController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [PhoneController],
      providers: [
        PhoneService,
        {
          provide: DataSource,
          useValue: {
            query: jest.fn(),
          },
        },
      ],
    }).compile();

    appController = app.get<PhoneController>(PhoneController);
  });

  describe('root', () => {
    it('should be defined', () => {
      expect(appController).toBeDefined();
    });
  });
});
