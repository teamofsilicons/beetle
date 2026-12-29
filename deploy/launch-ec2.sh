#!/bin/bash
# Starts an EC2 instance for a Beetle of your own and prints how to reach it. Run from your own machine.
# (beetle.teamofsilicons.com is described in Terraform instead: see README.md here.)
#
#   deploy/launch-ec2.sh                 t3.medium, Ubuntu 24.04, 40 GB, in your default region
#   BEETLE_INSTANCE_TYPE=t3.large deploy/launch-ec2.sh
#
# It makes (once, and reuses after): a key pair saved to ~/.ssh/NAME-ec2.pem, a security group
# open on 80 and 443 to everyone and on 22 to the address you run this from, and an Elastic IP so
# the host name survives a stop and start. Run it again to see the same instance.
set -euo pipefail
NAME=${BEETLE_NAME:-beetle}
REGION=${AWS_REGION:-$(aws configure get region)}
TYPE=${BEETLE_INSTANCE_TYPE:-t3.medium}
KEY="$HOME/.ssh/$NAME-ec2.pem"
aws() { command aws --region "$REGION" --output text "$@"; }

existing=$(aws ec2 describe-instances --filters "Name=tag:Name,Values=$NAME" "Name=instance-state-name,Values=pending,running,stopping,stopped" --query 'Reservations[].Instances[].InstanceId' | head -1)

if [ -z "$existing" ]; then
  ami=$(aws ssm get-parameter --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id --query Parameter.Value)
  vpc=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId')
  [ "$vpc" != "None" ] || { echo "This region has no default VPC. Set AWS_REGION, or make one: aws ec2 create-default-vpc" >&2; exit 1; }

  if [ ! -f "$KEY" ]; then
    aws ec2 delete-key-pair --key-name "$NAME" >/dev/null 2>&1 || true
    ( umask 077; aws ec2 create-key-pair --key-name "$NAME" --key-type ed25519 --query KeyMaterial > "$KEY" )
    echo "Saved the SSH key to $KEY"
  fi

  sg=$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$NAME" "Name=vpc-id,Values=$vpc" --query 'SecurityGroups[0].GroupId')
  if [ "$sg" = "None" ] || [ -z "$sg" ]; then
    sg=$(aws ec2 create-security-group --group-name "$NAME" --description "Beetle: web for everyone, SSH for its admin" --vpc-id "$vpc" --query GroupId)
    myip=$(curl -fsS https://checkip.amazonaws.com)
    aws ec2 authorize-security-group-ingress --group-id "$sg" --protocol tcp --port 22 --cidr "$myip/32" >/dev/null
    aws ec2 authorize-security-group-ingress --group-id "$sg" --protocol tcp --port 80 --cidr 0.0.0.0/0 >/dev/null
    aws ec2 authorize-security-group-ingress --group-id "$sg" --protocol tcp --port 443 --cidr 0.0.0.0/0 >/dev/null
  fi

  existing=$(aws ec2 run-instances --image-id "$ami" --instance-type "$TYPE" --key-name "$NAME" --security-group-ids "$sg" \
    --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=40,VolumeType=gp3,DeleteOnTermination=true}' \
    --metadata-options 'HttpTokens=required,HttpEndpoint=enabled' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$NAME}]" "ResourceType=volume,Tags=[{Key=Name,Value=$NAME}]" \
    --query 'Instances[0].InstanceId')
  echo "Started $existing ($TYPE). Waiting for it to run…"
  aws ec2 wait instance-running --instance-ids "$existing"
fi

ip=$(aws ec2 describe-addresses --filters "Name=tag:Name,Values=$NAME" --query 'Addresses[0].PublicIp')
if [ "$ip" = "None" ] || [ -z "$ip" ]; then
  alloc=$(aws ec2 allocate-address --domain vpc --tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=$NAME}]" --query AllocationId)
  aws ec2 associate-address --instance-id "$existing" --allocation-id "$alloc" >/dev/null
  ip=$(aws ec2 describe-addresses --allocation-ids "$alloc" --query 'Addresses[0].PublicIp')
fi

host="$(echo "$ip" | tr . -).sslip.io"
cat <<OUT
instance   $existing
address    $ip
host       $host
ssh        ssh -i $KEY ubuntu@$ip
next       deploy/push.sh $ip https://$host
OUT
