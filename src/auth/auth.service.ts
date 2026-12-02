import {
  Injectable,
  UnauthorizedException,
  Inject,
  forwardRef,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { UsersService } from '../users/users.service.js';
import { CreateUserDto } from '../users/dto/create-user.dto.js';
import { LoginDto } from './dto/login.dto.js';

// Hash ficticio para comparar también cuando el usuario no existe.
const DUMMY_PASSWORD_HASH =
  '$2a$10$8/3BR7BI6Fbaf9SndVyBlufqmK6JCvWzRuK8p6wJ7cYyJ3/ZlFfi.';

@Injectable()
export class AuthService {
  constructor(
    @Inject(forwardRef(() => UsersService))
    private readonly userService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  async register(createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  async login(loginDto: LoginDto) {
    const user = await this.userService.findByEmail(loginDto.email);

    const isMatch = await bcrypt.compare(
      loginDto.password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !isMatch) {
      throw new UnauthorizedException('Credenciales Invalidas');
    }

    const secret = this.configService.get<string>('JWT_SECRET');

    if (!secret) {
      throw new InternalServerErrorException(
        'La configuración de autenticación no está disponible',
      );
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      secret,
      { expiresIn: '8h' },
    );

    return { token };
  }
}
