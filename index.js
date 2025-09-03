import 'dotenv/config';
import express from 'express';
import {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
} from 'discord.js';
import {
  joinVoiceChannel,
} from '@discordjs/voice';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildBans,
  ],
  partials: [Partials.Channel],
});

const PREFIX = process.env.PREFIX || '.';
const VC_CHANNEL_ID = process.env.VC_CHANNEL_ID;
const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID;
const JAIL_ROLE_ID = process.env.JAIL_ROLE_ID;
const STAFF_ROLE_IDS = process.env.STAFF_ROLE_IDS ? process.env.STAFF_ROLE_IDS.split(',') : [];

// -------------------- HTTP Server (Render Keep-Alive) --------------------
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => res.send('Bot aktif!'));
app.listen(PORT, () => console.log(`HTTP server port ${PORT} üzerinde çalışıyor`));

// -------------------- Bot Hazırlığı --------------------
client.once('ready', async () => {
  console.log(`${client.user.tag} olarak giriş yapıldı!`);

  client.user.setActivity('.isim | .ban | .kick | .jail', { type: 'LISTENING' });
  client.user.setPresence({ status: 'online' });

  try {
    const channel = await client.channels.fetch(VC_CHANNEL_ID);
    if (!channel || channel.type !== ChannelType.GuildVoice) {
      console.log('Ses kanalı bulunamadı veya geçersiz.');
      return;
    }

    joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
    });
  } catch (err) {
    console.error('Ses kanalına bağlanırken hata:', err);
  }
});

// -------------------- Ban ve Kick Logları --------------------
client.on('guildBanAdd', async (ban) => {
  const logChannel = await ban.guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
  if (!logChannel || logChannel.type !== ChannelType.GuildText) return;

  logChannel.send(
    `🚫 **Ban atıldı:** ${ban.user.tag}\n**Sebep:** ${ban.reason || 'Belirtilmemiş'}`
  );
});

client.on('guildMemberRemove', async (member) => {
  try {
    const fetchedLogs = await member.guild.fetchAuditLogs({
      limit: 1,
      type: 20, // MEMBER_KICK
    });
    const kickLog = fetchedLogs.entries.first();

    if (!kickLog) return;

    const { executor, reason, target } = kickLog;
    if (target.id === member.id) {
      const logChannel = await member.guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
      if (logChannel && logChannel.type === ChannelType.GuildText) {
        logChannel.send(
          `👢 **Kick atıldı:** ${member.user.tag}\n**Atan:** ${executor.tag}\n**Sebep:** ${reason || 'Belirtilmemiş'}`
        );
      }
    }
  } catch (err) {
    console.error('Kick log alınırken hata:', err);
  }
});

// -------------------- Komutlar --------------------
client.on('messageCreate', async (message) => {
  if (!message.content.startsWith(PREFIX) || message.author.bot) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  // Yetki kontrolü
  if (['jail', 'ban', 'kick'].includes(command)) {
    if (!STAFF_ROLE_IDS.some((roleId) => message.member.roles.cache.has(roleId))) {
      return message.reply('Bu komutu kullanmak için yetkiniz yok.');
    }
  }

  // .jail komutu
  if (command === 'jail') {
    const targetArg = args[0];
    if (!targetArg) return message.reply('Bir kullanıcı ID veya mention giriniz.');

    const memberId = targetArg.replace(/[<@!>]/g, '');

    try {
      const member = await message.guild.members.fetch(memberId);
      if (!member) return message.reply('Kullanıcı bulunamadı.');

      const previousRoles = member.roles.cache.map((r) => r.id);
      for (const role of previousRoles) {
        if (role !== message.guild.id) {
          await member.roles.remove(role).catch(() => {});
        }
      }

      const jailRole = message.guild.roles.cache.get(JAIL_ROLE_ID);
      if (!jailRole) return message.reply('Jail rolü bulunamadı.');

      await member.roles.add(jailRole);
      message.reply(`${member.user.tag} jaile atıldı.`);

      const logChannel = await message.guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
      if (logChannel && logChannel.type === ChannelType.GuildText) {
        logChannel.send(
          `⛓️ **Jail:** ${member.user.tag} (${member.id})\n**Yetkili:** ${message.author.tag}`
        );
      }
    } catch (err) {
      console.error('Jail komutunda hata:', err);
      message.reply('Jail uygulanırken hata oluştu.');
    }
  }

  // .ban komutu
  if (command === 'ban') {
    const targetArg = args[0];
    if (!targetArg) return message.reply('Bir kullanıcı ID veya mention giriniz.');

    const reason = args.slice(1).join(' ') || 'Belirtilmemiş';
    const memberId = targetArg.replace(/[<@!>]/g, '');

    try {
      const member = await message.guild.members.fetch(memberId);
      if (!member) return message.reply('Kullanıcı bulunamadı.');

      await member.ban({ reason });
      message.reply(`${member.user.tag} sunucudan banlandı.`);

      const logChannel = await message.guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
      if (logChannel && logChannel.type === ChannelType.GuildText) {
        logChannel.send(
          `🚫 **Ban:** ${member.user.tag} (${member.id})\n**Sebep:** ${reason}\n**Yetkili:** ${message.author.tag}`
        );
      }
    } catch (err) {
      console.error('Ban komutunda hata:', err);
      message.reply('Ban uygulanırken hata oluştu.');
    }
  }

  // .kick komutu
  if (command === 'kick') {
    const targetArg = args[0];
    if (!targetArg) return message.reply('Bir kullanıcı ID veya mention giriniz.');

    const reason = args.slice(1).join(' ') || 'Belirtilmemiş';
    const memberId = targetArg.replace(/[<@!>]/g, '');

    try {
      const member = await message.guild.members.fetch(memberId);
      if (!member) return message.reply('Kullanıcı bulunamadı.');

      await member.kick(reason);
      message.reply(`${member.user.tag} sunucudan yollandı.`);

      const logChannel = await message.guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
      if (logChannel && logChannel.type === ChannelType.GuildText) {
        logChannel.send(
          `👢 **Kick:** ${member.user.tag} (${member.id})\n**Sebep:** ${reason}\n**Yetkili:** ${message.author.tag}`
        );
      }
    } catch (err) {
      console.error('Kick komutunda hata:', err);
      message.reply('Kick uygulanırken hata oluştu.');
    }
  }
});

client.login(process.env.TOKEN);